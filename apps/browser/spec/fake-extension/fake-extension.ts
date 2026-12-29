import { Backend, MANIFEST_VERSION } from "./backend";
import {
  Channel,
  ChannelPause,
  Context,
  ContextKind,
  copy,
  ExtensionContexts,
} from "./extension-contexts";
import { FakeEvent } from "./fake-event";
import { channelTo, EXTENSION_ID, EXTENSION_ORIGIN, FakePort, senderOf } from "./fake-port";
import { FakeStorageArea } from "./fake-storage-area";

export { Backend } from "./backend";
export { Channel, ChannelPause, Context, ContextKind } from "./extension-contexts";

// `runtime.lastError` messages.
// https://developer.chrome.com/docs/extensions/develop/concepts/messaging
const NO_RECEIVER = "Could not establish connection. Receiving end does not exist.";
const PORT_CLOSED = "The message port closed before a response was received.";

type ReceiveResponse = (response: unknown) => void;

/** The response to one message. Only the first one counts. */
class Reply {
  private isSent = false;

  constructor(private readonly deliver: (response: unknown, error?: string) => void) {}

  send(response: unknown): void {
    this.sendOnce(response);
  }

  fail(error: string): void {
    this.sendOnce(undefined, error);
  }

  private sendOnce(response: unknown, error?: string): void {
    if (this.isSent) {
      return;
    }

    this.isSent = true;
    this.deliver(copy(response), error);
  }
}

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
 * Every delivery is asynchronous. {@link FakeExtension.pause} holds back a channel's deliveries, to
 * force an order.
 *
 * Uses Jest fake timers: time only passes in {@link FakeExtension.advance}.
 */
export class FakeExtension {
  private readonly contexts = new ExtensionContexts();
  private readonly onMessage = new FakeEvent(this.contexts);
  private readonly onConnect = new FakeEvent(this.contexts);
  private readonly onStorageChanged = new FakeEvent(this.contexts);
  private lastError: { message: string } | undefined;
  private uninstall: (() => void) | undefined;

  /** The `chrome` global {@link install} puts in place. */
  readonly chrome;

  constructor(readonly backend: Backend) {
    this.chrome = {
      runtime: {
        id: EXTENSION_ID,
        getManifest: () => ({ manifest_version: MANIFEST_VERSION[backend] }),
        getURL: (path: string) => `${EXTENSION_ORIGIN}/${path}`,
        onMessage: this.onMessage.api,
        onConnect: this.onConnect.api,
        onInstalled: new FakeEvent(this.contexts).api,
        sendMessage: (message: unknown, callback?: ReceiveResponse) =>
          this.sendMessage(message, callback),
        connect: (info: { name: string }) => this.connect(info.name),
      },
      storage: {
        local: this.createStorageArea("local"),
        session: this.createStorageArea("session"),
        sync: this.createStorageArea("sync"),
        onChanged: this.onStorageChanged.api,
      },
    };
    Object.defineProperty(this.chrome.runtime, "lastError", { get: () => this.lastError });
  }

  /** Replaces `chrome`, the timers and `Promise.prototype.then` until {@link dispose}. */
  install(): void {
    const originalChrome = global.chrome;
    const uninstallContexts = this.contexts.install();
    global.chrome = this.chrome as unknown as typeof chrome;

    this.uninstall = () => {
      global.chrome = originalChrome;
      uninstallContexts();
    };
  }

  dispose(): void {
    this.uninstall?.();
    this.uninstall = undefined;
  }

  /** The context of the running code. `undefined` in the test itself. */
  get current(): Context | undefined {
    return this.contexts.current;
  }

  open(kind: ContextKind): Context {
    return this.contexts.open(kind);
  }

  /** Ends a context like closing its page: its timers, listeners and ports are gone. */
  close(context: Context): void {
    this.contexts.close(context);
  }

  /** Runs `action` as code of `context`. Everything it schedules stays in that context. */
  run<T>(context: Context, action: () => T): T {
    return this.contexts.run(context, action);
  }

  /** Holds back the deliveries of `channel` until the returned pause finishes. */
  pause(channel: Channel): ChannelPause {
    return this.contexts.pause(channel);
  }

  isPaused(channel: Channel): boolean {
    return this.contexts.isPaused(channel);
  }

  /** Passes `ms` in steps of `stepMs` and finishes the work that becomes due. */
  async advance(ms: number, stepMs?: number): Promise<void> {
    await this.contexts.advance(ms, stepMs);
  }

  private createStorageArea(name: string) {
    return new FakeStorageArea(this.contexts, this.backend, name, this.onStorageChanged).api;
  }

  /** Without a callback, returns a promise of the response. */
  private sendMessage(message: unknown, callback?: ReceiveResponse): Promise<unknown> | undefined {
    if (callback == null) {
      return new Promise((resolve) => this.dispatchMessage(message, resolve));
    }

    this.dispatchMessage(message, callback);
    return undefined;
  }

  private dispatchMessage(message: unknown, callback: ReceiveResponse): void {
    if (this.contexts.isCurrentClosed) {
      return;
    }

    const sender = this.contexts.current;
    const reply = new Reply((response, error) => {
      this.contexts.deliver(Channel.Response, sender, () =>
        this.receiveResponse(callback, response, error),
      );
    });

    const receivers = this.otherReceivers(this.onMessage);
    if (receivers.length === 0) {
      reply.fail(NO_RECEIVER);
      return;
    }

    const payload = copy(message);
    let undelivered = receivers.length;
    let isAnswerPending = false;
    for (const receiver of receivers) {
      this.contexts.deliver(Channel.Message, receiver, () => {
        const results = this.onMessage.emit(
          receiver,
          copy(payload),
          senderOf(sender),
          (response: unknown) => reply.send(response),
        );

        // A listener that returns `true` answers later.
        isAnswerPending ||= results.includes(true);
        undelivered--;
        if (undelivered === 0 && !isAnswerPending) {
          reply.fail(PORT_CLOSED);
        }
      });
    }
  }

  /** `runtime.lastError` is only set while the callback runs. */
  private receiveResponse(callback: ReceiveResponse, response: unknown, error?: string): void {
    this.lastError = error == null ? undefined : { message: error };
    try {
      callback(response);
    } finally {
      this.lastError = undefined;
    }
  }

  private connect(name: string): chrome.runtime.Port {
    const opener = this.contexts.current;
    const openerEnd = new FakePort(this.contexts, name, opener, opener);

    const receivers = this.otherReceivers(this.onConnect);
    if (receivers.length === 0) {
      openerEnd.closeFromOtherEnd();
      return openerEnd.api;
    }

    for (const receiver of receivers) {
      const receiverEnd = new FakePort(this.contexts, name, opener, receiver);
      openerEnd.connectTo(receiverEnd);
      receiverEnd.connectTo(openerEnd);

      this.contexts.deliver(channelTo(receiver), receiver, () => {
        // The opener can close before the connection arrives.
        if (receiverEnd.isOpen) {
          this.onConnect.emit(receiver, receiverEnd.api);
        }
      });
    }

    return openerEnd.api;
  }

  /**
   * A context does not receive its own messages and connections.
   * https://developer.chrome.com/docs/extensions/reference/api/runtime#method-sendMessage
   */
  private otherReceivers(event: FakeEvent): (Context | undefined)[] {
    return [...event.receivers].filter((receiver) => receiver !== this.contexts.current);
  }
}
