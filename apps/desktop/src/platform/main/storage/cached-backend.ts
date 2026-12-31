import { StorageBackend } from "./storage-backend";

const DEBOUNCE_DELAY_MS = 200;
const MAX_WAIT_MS = 5000;
const RETRY_DELAY_MS = 5000;

/**
 * Wrapper that adds an in-memory cache and debounced writes to any {@link StorageBackend}.
 * - Reads are always served from cache, initialized during construction.
 * - Writes update the cache immediately but debounce the write to the inner backend:
 *   each write resets a short delay timer ({@link DEBOUNCE_DELAY_MS}), and a separate
 *   max-wait timer ({@link MAX_WAIT_MS}) ensures continuous writes can't defer the
 *   flush indefinitely.
 * - A flush whose serialized store is identical to the last persisted one is skipped, so
 *   re-saving unchanged state (e.g. a periodic save of the same value) does not rewrite
 *   the whole storage file.
 * - A failed write keeps the pending changes and retries after {@link RETRY_DELAY_MS}.
 *   `onFlushError` is called once per streak of failures. Flushes run from timers, so a
 *   throw would surface as an uncaught exception in the Electron main process.
 * - Call {@link flush} before shutdown to persist any pending writes (e.g. in Electron's
 *   `will-quit`).
 */
export class CachedBackend implements StorageBackend {
  private cache: Record<string, unknown>;
  private delayTimer: ReturnType<typeof setTimeout> | null = null;
  private maxWaitTimer: ReturnType<typeof setTimeout> | null = null;
  private dirty = false;
  private flushFailing = false;
  /** Serialized form of the store as last persisted by the inner backend. */
  private lastPersisted: string | null;

  constructor(
    private inner: StorageBackend,
    private onFlushError: (error: unknown) => void,
  ) {
    this.cache = inner.read();
    this.lastPersisted = serialize(this.cache);
  }

  read(): Record<string, unknown> {
    return this.cache;
  }

  update(updater: (store: Record<string, unknown>) => Record<string, unknown>): void {
    this.cache = updater({ ...this.cache });
    this.dirty = true;
    this.scheduleFlush();
  }

  flush(): void {
    this.clearTimers();
    if (this.dirty) {
      const snapshot = { ...this.cache };
      const serialized = serialize(snapshot);
      if (serialized != null && serialized === this.lastPersisted) {
        // Nothing changed since the last write; rewriting the file would
        // only wear the disk (see #25573).
        this.dirty = false;
        this.flushFailing = false;
        return;
      }
      try {
        this.inner.update(() => snapshot);
        this.lastPersisted = serialized;
        this.dirty = false;
        this.flushFailing = false;
      } catch (error) {
        if (!this.flushFailing) {
          this.flushFailing = true;
          this.onFlushError(error);
        }
        this.delayTimer = setTimeout(() => this.flush(), RETRY_DELAY_MS);
      }
    }
  }

  private scheduleFlush(): void {
    // Reset the debounce delay timer on every write
    if (this.delayTimer != null) {
      clearTimeout(this.delayTimer);
    }
    this.delayTimer = setTimeout(() => this.flush(), DEBOUNCE_DELAY_MS);

    // Start a max-wait timer on the first write after a flush,
    // so continuous writes can't defer the flush forever
    if (this.maxWaitTimer == null) {
      this.maxWaitTimer = setTimeout(() => this.flush(), MAX_WAIT_MS);
    }
  }

  private clearTimers(): void {
    if (this.delayTimer != null) {
      clearTimeout(this.delayTimer);
      this.delayTimer = null;
    }
    if (this.maxWaitTimer != null) {
      clearTimeout(this.maxWaitTimer);
      this.maxWaitTimer = null;
    }
  }
}

/**
 * Serializes the store for change detection, or returns `null` when it cannot
 * be serialized. A `null` result never matches, so the write goes ahead and
 * the inner backend surfaces its own error for unserializable state.
 */
function serialize(store: Record<string, unknown>): string | null {
  try {
    return JSON.stringify(store);
  } catch {
    return null;
  }
}
