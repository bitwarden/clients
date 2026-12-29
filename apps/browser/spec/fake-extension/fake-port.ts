import { Channel, Context, ContextKind, copy, ExtensionContexts } from "./extension-contexts";
import { FakeEvent } from "./fake-event";

export const EXTENSION_ID = "fake-extension-id";
export const EXTENSION_ORIGIN = `chrome-extension://${EXTENSION_ID}`;

export function senderOf(context: Context | undefined): chrome.runtime.MessageSender {
  const page = context?.kind === ContextKind.Popup ? "popup/index.html" : "background.js";

  return {
    id: EXTENSION_ID,
    origin: EXTENSION_ORIGIN,
    url: `${EXTENSION_ORIGIN}/${page}`,
  };
}

/** The channel that carries connections and port messages to `context`. */
export function channelTo(context: Context | undefined): Channel {
  return context?.kind === ContextKind.Popup ? Channel.ToPopup : Channel.ToBackground;
}

/** One end of a port, used by `owner`. */
export class FakePort {
  /** What the extension's code sees. */
  readonly api: chrome.runtime.Port;

  private readonly onMessage: FakeEvent;
  private readonly onDisconnect: FakeEvent;
  private readonly otherEnds: FakePort[] = [];
  private _isOpen = true;

  constructor(
    private readonly contexts: ExtensionContexts,
    name: string,
    opener: Context | undefined,
    private readonly owner: Context | undefined,
  ) {
    this.onMessage = new FakeEvent(contexts);
    this.onDisconnect = new FakeEvent(contexts);
    this.api = {
      name,
      sender: senderOf(opener),
      onMessage: this.onMessage.api,
      onDisconnect: this.onDisconnect.api,
      postMessage: (message: unknown) => this.postMessage(message),
      disconnect: () => this.disconnect(),
    } as unknown as chrome.runtime.Port;

    if (owner != null) {
      contexts.onClose(owner, () => this.disconnect());
    }
  }

  get isOpen(): boolean {
    return this._isOpen;
  }

  connectTo(otherEnd: FakePort): void {
    this.otherEnds.push(otherEnd);
  }

  /**
   * Tells this end that the other one closed. `onDisconnect` only fires here, not on the end that
   * closed. https://developer.chrome.com/docs/extensions/develop/concepts/messaging#port-lifetime
   */
  closeFromOtherEnd(): void {
    this.contexts.schedule(this.owner, () => {
      if (!this._isOpen) {
        return;
      }

      this._isOpen = false;
      this.onDisconnect.emit(this.owner, this.api);
    });
  }

  private postMessage(message: unknown): void {
    // https://source.chromium.org/chromium/chromium/src/+/main:extensions/renderer/api/messaging/gin_port.cc
    if (!this._isOpen) {
      throw new Error("Attempting to use a disconnected port object");
    }
    if (this.contexts.isCurrentClosed) {
      return;
    }

    for (const otherEnd of this.otherEnds) {
      otherEnd.receive(copy(message));
    }
  }

  private receive(message: unknown): void {
    this.contexts.deliver(channelTo(this.owner), this.owner, () => {
      if (this._isOpen) {
        this.onMessage.emit(this.owner, message, this.api);
      }
    });
  }

  private disconnect(): void {
    if (!this._isOpen) {
      return;
    }

    this._isOpen = false;
    for (const otherEnd of this.otherEnds) {
      otherEnd.closeFromOtherEnd();
    }
  }
}
