import { AsyncLocalStorage } from "node:async_hooks";
import { setImmediate } from "node:timers";

/**
 * In-memory browser extension with several contexts (one background, any number of popups) sharing
 * one `chrome` global. Code of a context runs inside {@link FakeExtension.run}; the fake tracks the
 * running context through promises and timers, so it can tell sender from receiver.
 *
 *   popup                         fake chrome                         background
 *   runtime.sendMessage ──▶ [Channel.Message]  ──▶ runtime.onMessage
 *   callback            ◀── [Channel.Response] ◀── sendResponse
 *   runtime.connect     ──▶ [Channel.ToBackground] ──▶ runtime.onConnect, port.onMessage
 *   port.onMessage      ◀── [Channel.ToPopup]  ◀── port.postMessage
 *   storage.*.onChanged ◀── [Channel.Storage]  ──▶ storage.*.onChanged
 *
 * Every delivery is asynchronous. {@link FakeExtension.hold} queues a channel's deliveries until
 * {@link FakeExtension.release} or {@link FakeExtension.releaseNext}, to force an interleaving.
 *
 * Uses Jest fake timers: time only passes in {@link FakeExtension.advance}.
 */
export const Backend = Object.freeze({
  /** Manifest V3. */
  Chrome: "chrome",
  /** Manifest V2. */
  Firefox: "firefox",
} as const);
export type Backend = (typeof Backend)[keyof typeof Backend];

export const ContextKind = Object.freeze({
  Background: "background",
  Popup: "popup",
} as const);
export type ContextKind = (typeof ContextKind)[keyof typeof ContextKind];

export const Channel = Object.freeze({
  Message: "message",
  Response: "response",
  ToBackground: "toBackground",
  ToPopup: "toPopup",
  Storage: "storage",
} as const);
export type Channel = (typeof Channel)[keyof typeof Channel];

export type Context = Readonly<{ id: number; kind: ContextKind }>;

/** Every delivery and storage call takes this long, so work can start in the middle of other work. */
const LATENCY_MS = 1;
const EXTENSION_ID = "fake-extension-id";
const ORIGIN = `chrome-extension://${EXTENSION_ID}`;
const MANIFEST_VERSION: Record<Backend, 2 | 3> = { [Backend.Chrome]: 3, [Backend.Firefox]: 2 };

// `runtime.lastError` messages.
// https://developer.chrome.com/docs/extensions/develop/concepts/messaging
const NO_RECEIVER = "Could not establish connection. Receiving end does not exist.";
const PORT_CLOSED = "The message port closed before a response was received.";

type Callback = (...args: any[]) => unknown;
type Listener = { fn: Callback; context: Context | undefined };
type Changes = Record<string, { oldValue?: unknown; newValue?: unknown }>;

// Messages cross a process boundary: receivers get a copy.
const copy = <T>(value: T): T =>
  value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);

export class FakeExtension {
  private readonly contexts = new AsyncLocalStorage<Context | undefined>();
  private readonly closed = new Set<Context>();
  private readonly held = new Map<Channel, (() => void)[]>();
  private readonly listenerLists: Listener[][] = [];
  private readonly portsOf = new Map<Context, chrome.runtime.Port[]>();
  private lastError: { message: string } | undefined;
  private nextId = 0;
  private uninstall: (() => void) | undefined;

  private readonly onMessage = this.event();
  private readonly onConnect = this.event();
  private readonly storageChanged = this.event();

  /** The `chrome` global {@link install} puts in place. */
  readonly chrome = {
    runtime: {
      id: EXTENSION_ID,
      getManifest: () => ({ manifest_version: MANIFEST_VERSION[this.backend] }),
      getURL: (path: string) => `${ORIGIN}/${path}`,
      onMessage: this.onMessage.api,
      onConnect: this.onConnect.api,
      onInstalled: this.event().api,
      sendMessage: (message: unknown, callback?: (response: unknown) => void) =>
        this.sendMessage(message, callback),
      connect: (info: { name: string }) => this.connect(info.name),
    },
    storage: {
      local: this.storageArea("local"),
      session: this.storageArea("session"),
      sync: this.storageArea("sync"),
      onChanged: this.storageChanged.api,
    },
  };

  constructor(readonly backend: Backend) {
    Object.defineProperty(this.chrome.runtime, "lastError", { get: () => this.lastError });
  }

  /** Replaces `chrome`, the timers and `Promise.prototype.then` until {@link dispose}. */
  install(): void {
    jest.useFakeTimers();
    const originalChrome = global.chrome;
    const { setTimeout: fakeTimeout, setInterval: fakeInterval } = global;
    const originalThen = Promise.prototype.then;
    const bind = (fn: any) => this.bind(fn);
    const bindTimer = (fn: Callback) => this.bindTimer(fn);

    global.chrome = this.chrome as unknown as typeof chrome;
    global.setTimeout = ((fn: Callback, ms?: number, ...args: any[]) =>
      fakeTimeout(bindTimer(fn), ms, ...args)) as typeof setTimeout;
    global.setInterval = ((fn: Callback, ms?: number, ...args: any[]) =>
      fakeInterval(bindTimer(fn), ms, ...args)) as typeof setInterval;
    // zone.js runs queued promise callbacks of all contexts in one microtask, which has the context
    // of whichever callback came first.
    Promise.prototype.then = function (this: Promise<unknown>, onFulfilled: any, onRejected: any) {
      return originalThen.call(this, bind(onFulfilled), bind(onRejected));
    } as typeof originalThen;

    this.uninstall = () => {
      Promise.prototype.then = originalThen;
      global.setTimeout = fakeTimeout;
      global.setInterval = fakeInterval;
      global.chrome = originalChrome;
      jest.useRealTimers();
    };
  }

  dispose(): void {
    this.uninstall?.();
    this.uninstall = undefined;
  }

  open(kind: ContextKind): Context {
    return Object.freeze({ id: this.nextId++, kind });
  }

  /** Ends a context like closing its page: its listeners, timers and ports are gone. */
  close(context: Context): void {
    this.closed.add(context);
    for (const listeners of this.listenerLists) {
      const kept = listeners.filter((l) => l.context !== context);
      listeners.splice(0, listeners.length, ...kept);
    }
    this.portsOf.get(context)?.forEach((port) => port.disconnect());
    this.portsOf.delete(context);
  }

  /** Runs `fn` as code of `context`; everything it schedules stays in that context. */
  run<T>(context: Context, fn: () => T): T {
    return this.contexts.run(context, fn);
  }

  get current(): Context | undefined {
    return this.contexts.getStore();
  }

  hold(channel: Channel): void {
    this.held.set(channel, this.held.get(channel) ?? []);
  }

  /** Delivers everything held on `channel`, in order, and stops holding it. */
  release(channel: Channel): void {
    const queued = this.held.get(channel) ?? [];
    this.held.delete(channel);
    queued.forEach((deliver) => deliver());
  }

  /** Delivers one held delivery and keeps holding the channel. A later `index` reorders. */
  releaseNext(channel: Channel, index = 0): void {
    const [deliver] = this.held.get(channel)?.splice(index, 1) ?? [];
    deliver?.();
  }

  /** How many deliveries are held on `channel`. */
  pending(channel: Channel): number {
    return this.held.get(channel)?.length ?? 0;
  }

  /**
   * Passes `ms` in steps of `stepMs` and finishes all promise callbacks after each. Jest's own async
   * variants wait for a real timer per step, which is slower.
   */
  async advance(ms: number, stepMs = 1): Promise<void> {
    for (let i = 0; i < ms; i += stepMs) {
      jest.advanceTimersByTime(stepMs);
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
  }

  private bind<T>(fn: T): T {
    if (typeof fn !== "function") {
      return fn;
    }
    const context = this.current;
    return ((...args: unknown[]) => this.contexts.run(context, () => fn(...args))) as T;
  }

  private bindTimer(fn: Callback): Callback {
    const context = this.current;
    return (...args) => {
      if (context != null && this.closed.has(context)) {
        return;
      }
      this.contexts.run(context, () => fn(...args));
    };
  }

  private get isClosed(): boolean {
    return this.current != null && this.closed.has(this.current);
  }

  private deliver(channel: Channel, receiver: Context | undefined, fn: () => void): void {
    const later = () => this.contexts.run(receiver, () => setTimeout(fn, LATENCY_MS));
    const queue = this.held.get(channel);
    if (queue != null) {
      queue.push(later);
      return;
    }
    later();
  }

  private event() {
    const listeners: Listener[] = [];
    this.listenerLists.push(listeners);
    const api = {
      addListener: (fn: Callback) => {
        if (!this.isClosed) {
          listeners.push({ fn, context: this.current });
        }
      },
      removeListener: (fn: Callback) => {
        const index = listeners.findIndex((l) => l.fn === fn);
        if (index >= 0) {
          listeners.splice(index, 1);
        }
      },
      hasListener: (fn: Callback) => listeners.some((l) => l.fn === fn),
    };
    return { api, listeners };
  }

  private contextsOf(listeners: Listener[]): Set<Context | undefined> {
    return new Set(listeners.map((l) => l.context));
  }

  private sender(context: Context | undefined): chrome.runtime.MessageSender {
    const page = context?.kind === ContextKind.Popup ? "popup/index.html" : "background.js";
    return { id: EXTENSION_ID, origin: ORIGIN, url: `${ORIGIN}/${page}` };
  }

  private sendMessage(message: unknown, callback?: (response: unknown) => void) {
    const from = this.current;
    let resolve: (response: unknown) => void = () => {};
    // Without a callback, `sendMessage` returns a promise of the response.
    const promise = callback == null ? new Promise((r) => (resolve = r)) : undefined;
    if (this.isClosed) {
      return promise;
    }

    let answered = false;
    const respond = (response: unknown, error?: string) => {
      if (answered) {
        return;
      }
      answered = true;
      const payload = copy(response);
      this.deliver(Channel.Response, from, () => {
        this.lastError = error == null ? undefined : { message: error };
        try {
          (callback ?? resolve)(payload);
        } finally {
          this.lastError = undefined;
        }
      });
    };

    // A context does not receive its own messages.
    // https://developer.chrome.com/docs/extensions/reference/api/runtime#method-sendMessage
    const receivers = this.contextsOf(this.onMessage.listeners.filter((l) => l.context !== from));
    if (receivers.size === 0) {
      respond(undefined, NO_RECEIVER);
      return promise;
    }

    const payload = copy(message);
    let undelivered = receivers.size;
    let keptOpen = false;
    for (const receiver of receivers) {
      this.deliver(Channel.Message, receiver, () => {
        undelivered--;
        const listeners = this.onMessage.listeners.filter((l) => l.context === receiver);
        for (const { fn } of listeners) {
          // A listener returning `true` answers later.
          const later = fn(copy(payload), this.sender(from), respond) === true;
          keptOpen ||= later;
        }
        if (undelivered === 0 && !keptOpen) {
          respond(undefined, PORT_CLOSED);
        }
      });
    }
    return promise;
  }

  private connect(name: string): chrome.runtime.Port {
    const from = this.current;
    const receivers = this.contextsOf(this.onConnect.listeners.filter((l) => l.context !== from));
    const ends: ReturnType<FakeExtension["portEnd"]>[] = [];
    const own = this.portEnd(name, from, from, () => ends);
    this.trackPort(from, own.port);

    if (receivers.size === 0) {
      this.contexts.run(from, () => setTimeout(() => own.closeFromPeer(), LATENCY_MS));
      return own.port;
    }

    for (const receiver of receivers) {
      const end = this.portEnd(name, from, receiver, () => [own]);
      ends.push(end);
      this.trackPort(receiver, end.port);
      this.deliver(this.channelTo(receiver), receiver, () => {
        // The opener closed before the connection arrived.
        if (!end.isOpen()) {
          return;
        }
        this.onConnect.listeners
          .filter((l) => l.context === receiver)
          .forEach((l) => l.fn(end.port));
      });
    }
    return own.port;
  }

  private trackPort(context: Context | undefined, port: chrome.runtime.Port): void {
    if (context != null) {
      this.portsOf.set(context, [...(this.portsOf.get(context) ?? []), port]);
    }
  }

  private channelTo(context: Context | undefined): Channel {
    return context?.kind === ContextKind.Popup ? Channel.ToPopup : Channel.ToBackground;
  }

  /** One end of a port, used by `owner`; `peers` are the other ends. */
  private portEnd(
    name: string,
    opener: Context | undefined,
    owner: Context | undefined,
    peers: () => { receive: (message: unknown) => void; closeFromPeer: () => void }[],
  ) {
    const onMessage = this.event();
    const onDisconnect = this.event();
    let open = true;

    const port = {
      name,
      sender: this.sender(opener),
      onMessage: onMessage.api,
      onDisconnect: onDisconnect.api,
      // https://source.chromium.org/chromium/chromium/src/+/main:extensions/renderer/api/messaging/gin_port.cc
      postMessage: (message: unknown) => {
        if (!open) {
          throw new Error("Attempting to use a disconnected port object");
        }
        if (!this.isClosed) {
          const payload = copy(message);
          peers().forEach((peer) => peer.receive(payload));
        }
      },
      disconnect: () => {
        if (open) {
          open = false;
          peers().forEach((peer) => peer.closeFromPeer());
        }
      },
    } as unknown as chrome.runtime.Port;

    return {
      port,
      isOpen: () => open,
      receive: (message: unknown) =>
        this.deliver(this.channelTo(owner), owner, () => {
          if (open) {
            [...onMessage.listeners].forEach((l) => l.fn(copy(message), port));
          }
        }),
      // `onDisconnect` fires on the other end only.
      // https://developer.chrome.com/docs/extensions/develop/concepts/messaging#port-lifetime
      closeFromPeer: () => {
        this.contexts.run(owner, () =>
          setTimeout(() => {
            if (open) {
              open = false;
              [...onDisconnect.listeners].forEach((l) => l.fn(port));
            }
          }, LATENCY_MS),
        );
      },
    };
  }

  /**
   * Whether `set` reports a key in `onChanged`.
   *
   *   Chrome: only when the value differs.
   *   https://github.com/chromium/chromium/blob/main/components/value_store/leveldb_value_store.cc (`AddToBatch`)
   *   Firefox: always.
   *   https://github.com/mozilla-firefox/firefox/blob/main/toolkit/components/extensions/ExtensionStorageIDB.sys.mjs (`set`)
   */
  private reportsChange(oldValue: unknown, newValue: unknown): boolean {
    return (
      this.backend === Backend.Firefox || JSON.stringify(oldValue) !== JSON.stringify(newValue)
    );
  }

  private storageArea(areaName: string) {
    const values = new Map<string, unknown>();
    const onChanged = this.event();

    const notify = (changes: Changes) => {
      const all = [...onChanged.listeners, ...this.storageChanged.listeners];
      for (const receiver of this.contextsOf(all)) {
        this.deliver(Channel.Storage, receiver, () => {
          onChanged.listeners
            .filter((l) => l.context === receiver)
            .forEach((l) => l.fn(copy(changes)));
          this.storageChanged.listeners
            .filter((l) => l.context === receiver)
            .forEach((l) => l.fn(copy(changes), areaName));
        });
      }
    };
    const keysOf = (keys: string | string[] | null | undefined) => {
      if (keys == null) {
        return [...values.keys()];
      }
      return typeof keys === "string" ? [keys] : keys;
    };

    const done = (callback?: (result?: any) => void, result?: unknown) => {
      if (callback != null) {
        setTimeout(() => callback(result), LATENCY_MS);
      }
    };

    return {
      onChanged: onChanged.api,
      get: (keys: string | string[] | null, callback?: (items: any) => void) => {
        const found = keysOf(keys).filter((key) => values.has(key));
        done(callback, Object.fromEntries(found.map((key) => [key, copy(values.get(key))])));
      },
      set: (items: Record<string, unknown>, callback?: () => void) => {
        if (this.isClosed) {
          return;
        }
        for (const [key, value] of Object.entries(items)) {
          const oldValue = values.get(key);
          const newValue = copy(value);
          values.set(key, newValue);
          if (this.reportsChange(oldValue, newValue)) {
            notify({ [key]: { oldValue, newValue } });
          }
        }
        done(callback);
      },
      remove: (keys: string | string[], callback?: () => void) => {
        if (this.isClosed) {
          return;
        }
        for (const key of keysOf(keys).filter((k) => values.has(k))) {
          const oldValue = values.get(key);
          values.delete(key);
          notify({ [key]: { oldValue } });
        }
        done(callback);
      },
      getKeys: async () => [...values.keys()],
    };
  }
}
