/**
 * How many removed tabs are remembered. It bounds the memory removals hold; it is not tuned to how
 * late signals arrive.
 */
export const RECENT_REMOVALS_CAPACITY = 1024;

/**
 * The age below which forgetting a removal is reported. A diagnostic threshold only: it decides what
 * is reported, never what is forgotten.
 */
export const RECENT_REMOVAL_WARNING_MS = 60_000;

/** Reports a removal forgotten while still recent, with its age in milliseconds. */
export type RecentRemovalEvicted = (tabId: number, ageMs: number) => void;

/** One removal, as a slot of the ring holds it. */
type Removal = Readonly<{ tabId: number; removedAt: number }>;

/**
 * The tabs most recently removed, so that a late signal for a removed tab is ignored instead of
 * bringing the tab back. Late signals are expected within moments of a removal, so the removals are
 * kept in a ring of {@link RECENT_REMOVALS_CAPACITY} slots: each new removal is written to the next
 * slot, overwriting the oldest once the ring is full. Overwriting a tab's latest removal within
 * {@link RECENT_REMOVAL_WARNING_MS} of its being made is reported, because a late signal for the tab
 * could still arrive.
 */
export class RecentRemovals {
  /** The ring of removals. A slot not yet written is `undefined`. */
  private readonly ring: Array<Removal | undefined>;
  /** The slot the next removal is written to. */
  private next = 0;
  /** Each removed tab's id, mapped to the slot that holds its latest removal. */
  private readonly latest = new Map<number, number>();

  /**
   * @param onRecentRemovalEvicted - Called when a tab's latest removal is overwritten within
   * {@link RECENT_REMOVAL_WARNING_MS} of being made.
   * @param now - The current time, in milliseconds.
   * @param capacity - How many slots the ring has.
   * @throws RangeError when `capacity` is not a positive integer.
   */
  constructor(
    private readonly onRecentRemovalEvicted: RecentRemovalEvicted = () => {},
    private readonly now: () => number = Date.now,
    private readonly capacity: number = RECENT_REMOVALS_CAPACITY,
  ) {
    if (!Number.isInteger(capacity) || capacity < 1) {
      throw new RangeError(`RecentRemovals capacity must be a positive integer; got ${capacity}.`);
    }
    this.ring = new Array<Removal | undefined>(capacity);
  }

  /**
   * Records the tab as removed now, in the next slot. When that slot holds another tab's latest
   * removal, that tab is forgotten. An older removal of a tab removed again since is overwritten
   * without loss.
   */
  add(tabId: number): void {
    const removedAt = this.now();
    const slot = this.next;
    const overwritten = this.ring[slot];
    if (overwritten && this.latest.get(overwritten.tabId) === slot) {
      this.latest.delete(overwritten.tabId);
      const ageMs = removedAt - overwritten.removedAt;
      if (overwritten.tabId !== tabId && ageMs < RECENT_REMOVAL_WARNING_MS) {
        this.onRecentRemovalEvicted(overwritten.tabId, ageMs);
      }
    }

    this.ring[slot] = { tabId, removedAt };
    this.latest.set(tabId, slot);
    this.next = (slot + 1) % this.capacity;
  }

  /** Whether the tab's latest removal is still in the ring. */
  has(tabId: number): boolean {
    // FIXME (PM-49370): Once the extension can record performance events, record one when a removal
    // blocks a late signal, with the removal's age, to measure how late a late signal arrives.
    // Record it at the guards that block signals, not here: some callers look a removal up for
    // other reasons, such as reading a removed tab's enabled set right after its removal. The
    // measurement should set the diagnostic threshold, and confirm the capacity holds every removal
    // a late signal can still reach.
    return this.latest.has(tabId);
  }

  /** Forgets every removal. */
  clear(): void {
    this.ring.fill(undefined);
    this.latest.clear();
    this.next = 0;
  }
}
