import { AsyncLocalStorage } from "node:async_hooks";

/**
 * In-memory MV3 extension with several contexts (background, popup) sharing one `chrome` global.
 * Each context's code runs inside {@link FakeExtension.run}; the fake tracks the running context
 * through promises and timers, so it delivers messages and port traffic to the other context only,
 * like Chrome does.
 *
 *   popup                         fake chrome                         background
 *   runtime.sendMessage ──▶ [Channel.Message]  ──▶ runtime.onMessage
 *   callback            ◀── [Channel.Response] ◀── sendResponse
 *   runtime.connect     ──▶ [Channel.ToBackground] ──▶ runtime.onConnect, port.onMessage
 *   port.onMessage      ◀── [Channel.ToPopup]  ◀── port.postMessage
 *   storage.*.onChanged ◀── [Channel.Storage]  ──▶ storage.*.onChanged
 *
 * Every delivery is asynchronous. {@link FakeExtension.hold} queues a channel's deliveries until
 * {@link FakeExtension.release}, to force an interleaving.
 */
export const Context = Object.freeze({
  Background: "background",
  Popup: "popup",
} as const);
export type Context = (typeof Context)[keyof typeof Context];

export const Channel = Object.freeze({
  Message: "message",
  Response: "response",
  ToBackground: "toBackground",
  ToPopup: "toPopup",
  Storage: "storage",
} as const);
export type Channel = (typeof Channel)[keyof typeof Channel];

const EXTENSION_ID = "fake-extension-id";
const ORIGIN = `chrome-extension://${EXTENSION_ID}`;
const SETTLE_ROUNDS = 200;

// Chrome's `runtime.lastError` messages.
// https://developer.chrome.com/docs/extensions/develop/concepts/messaging
const NO_RECEIVER = "Could not establish connection. Receiving end does not exist.";
const PORT_CLOSED = "The message port closed before a response was received.";

type Listener = { fn: (...args: any[]) => unknown; context: Context | undefined };

// Messages cross a process boundary in Chrome: receivers get a copy.
const copy = <T>(value: T): T =>
  value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);

export class FakeExtension {
  private readonly contexts = new AsyncLocalStorage<Context>();
  private readonly held = new Map<Channel, (() => void)[]>();
  private lastError: { message: string } | undefined;

  private readonly onMessage = this.event();
  private readonly onConnect = this.event();
  private readonly storageChanged = this.event();
  private readonly local = this.storageArea("local");
  private readonly session = this.storageArea("session");

  /** The `chrome` global to install for the test. */
  readonly chrome = {
    runtime: {
      id: EXTENSION_ID,
      getManifest: () => ({ manifest_version: 3 }),
      getURL: (path: string) => `${ORIGIN}/${path}`,
      onMessage: this.onMessage.api,
      onConnect: this.onConnect.api,
      onInstalled: this.event().api,
      sendMessage: (message: unknown, callback?: (response: unknown) => void) =>
        this.sendMessage(message, callback),
      connect: (info: { name: string }) => this.connect(info.name),
    },
    storage: {
      local: this.local,
      session: this.session,
      sync: this.storageArea("sync"),
      onChanged: this.storageChanged.api,
    },
  };

  constructor() {
    Object.defineProperty(this.chrome.runtime, "lastError", { get: () => this.lastError });
  }

  /** Runs `fn` as code of `context`; everything it schedules stays in that context. */
  run<T>(context: Context, fn: () => T): T {
    return this.contexts.run(context, fn);
  }

  hold(channel: Channel): void {
    this.held.set(channel, this.held.get(channel) ?? []);
  }

  release(channel: Channel): void {
    const queued = this.held.get(channel) ?? [];
    this.held.delete(channel);
    queued.forEach((deliver) => deliver());
  }

  /** Waits {@link SETTLE_ROUNDS} macrotasks, enough for the deliveries the tests chain. */
  async settle(): Promise<void> {
    for (let i = 0; i < SETTLE_ROUNDS; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  private get current(): Context | undefined {
    return this.contexts.getStore();
  }

  private deliver(channel: Channel, fn: () => void): void {
    const later = () => setTimeout(fn, 0);
    const queue = this.held.get(channel);
    if (queue != null) {
      queue.push(later);
      return;
    }
    later();
  }

  private invoke(listener: Listener, args: unknown[]): unknown {
    const call = () => listener.fn(...args);
    return listener.context == null ? call() : this.contexts.run(listener.context, call);
  }

  /** Calls `callback` in its sender's context with `lastError` set for its duration. */
  private callBack(callback: () => void, error: string | undefined): void {
    this.lastError = error == null ? undefined : { message: error };
    try {
      callback();
    } finally {
      this.lastError = undefined;
    }
  }

  private event() {
    const listeners: Listener[] = [];
    const api = {
      addListener: (fn: Listener["fn"]) => {
        listeners.push({ fn, context: this.current });
      },
      removeListener: (fn: Listener["fn"]) => {
        const index = listeners.findIndex((l) => l.fn === fn);
        if (index >= 0) {
          listeners.splice(index, 1);
        }
      },
      hasListener: (fn: Listener["fn"]) => listeners.some((l) => l.fn === fn),
    };
    return { api, listeners };
  }

  private sender(context: Context | undefined): chrome.runtime.MessageSender {
    const page = context === Context.Popup ? "popup/index.html" : "background.js";
    return { id: EXTENSION_ID, origin: ORIGIN, url: `${ORIGIN}/${page}` };
  }

  private sendMessage(message: unknown, callback?: (response: unknown) => void) {
    const from = this.current;
    // Without a callback, Chrome returns a promise of the response.
    let resolve: (response: unknown) => void = () => {};
    const promise = callback == null ? new Promise((r) => (resolve = r)) : undefined;
    const respond = (response: unknown, error?: string) => {
      const reply = () =>
        this.contexts.run(from, () => this.callBack(() => (callback ?? resolve)(response), error));
      this.deliver(Channel.Response, reply);
    };

    // Chrome does not deliver a context's messages to that context's own listeners.
    const receivers = this.onMessage.listeners.filter((l) => l.context !== from);
    if (receivers.length === 0) {
      respond(undefined, NO_RECEIVER);
      return promise;
    }

    this.deliver(Channel.Message, () => {
      let answered = false;
      let keptOpen = false;
      const sendResponse = (response: unknown) => {
        if (answered) {
          return;
        }
        answered = true;
        respond(copy(response));
      };

      for (const receiver of receivers) {
        const result = this.invoke(receiver, [copy(message), this.sender(from), sendResponse]);
        keptOpen ||= result === true;
      }

      if (!answered && !keptOpen) {
        respond(undefined, PORT_CLOSED);
      }
    });

    return promise;
  }

  private connect(name: string): chrome.runtime.Port {
    const from = this.current;
    const toOther = from === Context.Popup ? Channel.ToBackground : Channel.ToPopup;
    const toSelf = from === Context.Popup ? Channel.ToPopup : Channel.ToBackground;

    const own = this.port(name, this.sender(from));
    const other = this.port(name, this.sender(from));
    own.link(other.port, toOther);
    other.link(own.port, toSelf);

    this.deliver(toOther, () => {
      this.onConnect.listeners
        .filter((l) => l.context !== from)
        .forEach((l) => this.invoke(l, [other.port]));
    });
    return own.port;
  }

  private port(name: string, sender: chrome.runtime.MessageSender) {
    const onMessage = this.event();
    const onDisconnect = this.event();
    let peer: { port: chrome.runtime.Port; channel: Channel } | undefined;

    const port = {
      name,
      sender,
      onMessage: onMessage.api,
      onDisconnect: onDisconnect.api,
      postMessage: (message: unknown) => {
        if (peer == null) {
          return;
        }
        const target = peer.port as unknown as { deliverMessage: (m: unknown) => void };
        this.deliver(peer.channel, () => target.deliverMessage(copy(message)));
      },
      disconnect: () => {},
      deliverMessage: (message: unknown) => {
        onMessage.listeners.forEach((l) => this.invoke(l, [message, port]));
      },
    };

    return {
      port: port as unknown as chrome.runtime.Port,
      link: (target: chrome.runtime.Port, channel: Channel) => {
        peer = { port: target, channel };
      },
    };
  }

  private storageArea(areaName: string) {
    const values = new Map<string, unknown>();
    const onChanged = this.event();

    const notify = (changes: Record<string, { oldValue?: unknown; newValue?: unknown }>) => {
      this.deliver(Channel.Storage, () => {
        onChanged.listeners.forEach((l) => this.invoke(l, [copy(changes)]));
        this.storageChanged.listeners.forEach((l) => this.invoke(l, [copy(changes), areaName]));
      });
    };
    const keysOf = (keys: string | string[] | null | undefined) =>
      keys == null ? [...values.keys()] : typeof keys === "string" ? [keys] : keys;
    const done = (callback?: (result?: any) => void, result?: unknown) =>
      setTimeout(() => callback?.(result), 0);

    return {
      onChanged: onChanged.api,
      get: (
        keys: string | string[] | null,
        callback?: (items: Record<string, unknown>) => void,
      ) => {
        const items: Record<string, unknown> = {};
        keysOf(keys)
          .filter((key) => values.has(key))
          .forEach((key) => (items[key] = copy(values.get(key))));
        done(callback, items);
      },
      set: (items: Record<string, unknown>, callback?: () => void) => {
        Object.entries(items).forEach(([key, value]) => {
          const oldValue = values.get(key);
          values.set(key, copy(value));
          // Chrome reports changed values only.
          if (JSON.stringify(oldValue) !== JSON.stringify(value)) {
            notify({ [key]: { oldValue, newValue: copy(value) } });
          }
        });
        done(callback);
      },
      remove: (keys: string | string[], callback?: () => void) => {
        keysOf(keys)
          .filter((key) => values.has(key))
          .forEach((key) => {
            const oldValue = values.get(key);
            values.delete(key);
            notify({ [key]: { oldValue } });
          });
        done(callback);
      },
      getKeys: async () => [...values.keys()],
      clear: (callback?: () => void) => {
        values.clear();
        done(callback);
      },
    };
  }
}
