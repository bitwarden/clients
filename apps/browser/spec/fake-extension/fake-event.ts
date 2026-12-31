import { Callback, Context, ExtensionContexts } from "./extension-contexts";

type Listener = { callback: Callback; context: Context | undefined };

/** An event such as `chrome.runtime.onMessage`. Remembers which context each listener is from. */
export class FakeEvent {
  private listeners: Listener[] = [];

  /** What the extension's code sees. */
  readonly api = {
    addListener: (callback: Callback) => this.add(callback),
    removeListener: (callback: Callback) => this.remove(callback),
    hasListener: (callback: Callback) => this.has(callback),
  };

  constructor(private readonly contexts: ExtensionContexts) {}

  /** The open contexts that listen. */
  get receivers(): Set<Context | undefined> {
    return new Set(this.openListeners().map((listener) => listener.context));
  }

  /** Calls the listeners of `receiver` and returns what they return. */
  emit(receiver: Context | undefined, ...args: unknown[]): unknown[] {
    return this.openListeners()
      .filter((listener) => listener.context === receiver)
      .map((listener) => listener.callback(...args));
  }

  private openListeners(): Listener[] {
    return this.listeners.filter((listener) => !this.contexts.isClosed(listener.context));
  }

  private add(callback: Callback): void {
    this.listeners.push({ callback, context: this.contexts.current });
  }

  private remove(callback: Callback): void {
    const index = this.listeners.findIndex((listener) => listener.callback === callback);
    if (index >= 0) {
      this.listeners.splice(index, 1);
    }
  }

  private has(callback: Callback): boolean {
    return this.listeners.some((listener) => listener.callback === callback);
  }
}
