import { Backend, reportsChange } from "./backend";
import { Channel, copy, ExtensionContexts } from "./extension-contexts";
import { FakeEvent } from "./fake-event";

type Keys = string | string[] | null | undefined;
type Changes = Record<string, { oldValue?: unknown; newValue?: unknown }>;

/** One storage area, e.g. `chrome.storage.local`. */
export class FakeStorageArea {
  private readonly values = new Map<string, unknown>();
  private readonly onChanged: FakeEvent;

  /** What the extension's code sees. */
  readonly api;

  constructor(
    private readonly contexts: ExtensionContexts,
    private readonly backend: Backend,
    private readonly name: string,
    /** `chrome.storage.onChanged`, which reports the changes of all areas. */
    private readonly onAnyAreaChanged: FakeEvent,
  ) {
    this.onChanged = new FakeEvent(contexts);
    this.api = {
      onChanged: this.onChanged.api,
      get: (keys: Keys, callback?: (items: any) => void) => this.get(keys, callback),
      set: (items: Record<string, unknown>, callback?: () => void) => this.set(items, callback),
      remove: (keys: string | string[], callback?: () => void) => this.remove(keys, callback),
      getKeys: async () => [...this.values.keys()],
    };
  }

  private get(keys: Keys, callback?: (items: any) => void): void {
    const items: Record<string, unknown> = {};
    for (const key of this.storedKeys(keys)) {
      items[key] = copy(this.values.get(key));
    }

    this.answer(() => callback?.(items));
  }

  private set(items: Record<string, unknown>, callback?: () => void): void {
    if (this.contexts.isCurrentClosed) {
      return;
    }

    for (const [key, value] of Object.entries(items)) {
      const oldValue = this.values.get(key);
      const newValue = copy(value);
      this.values.set(key, newValue);

      if (reportsChange(this.backend, oldValue, newValue)) {
        this.report({ [key]: { oldValue, newValue } });
      }
    }

    this.answer(callback);
  }

  private remove(keys: string | string[], callback?: () => void): void {
    if (this.contexts.isCurrentClosed) {
      return;
    }

    for (const key of this.storedKeys(keys)) {
      const oldValue = this.values.get(key);
      this.values.delete(key);
      this.report({ [key]: { oldValue } });
    }

    this.answer(callback);
  }

  /** The `keys` that have a value. All of them for `null`. */
  private storedKeys(keys: Keys): string[] {
    if (keys == null) {
      return [...this.values.keys()];
    }

    const wanted = typeof keys === "string" ? [keys] : keys;
    return wanted.filter((key) => this.values.has(key));
  }

  private answer(callback?: () => void): void {
    if (callback != null) {
      this.contexts.schedule(this.contexts.current, callback);
    }
  }

  private report(changes: Changes): void {
    const receivers = new Set([...this.onChanged.receivers, ...this.onAnyAreaChanged.receivers]);

    for (const receiver of receivers) {
      this.contexts.deliver(Channel.Storage, receiver, () => {
        this.onChanged.emit(receiver, copy(changes));
        this.onAnyAreaChanged.emit(receiver, copy(changes), this.name);
      });
    }
  }
}
