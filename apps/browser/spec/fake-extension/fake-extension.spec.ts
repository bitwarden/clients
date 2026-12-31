import { firstValueFrom, timer } from "rxjs";

import { Backend, Channel, Context, ContextKind, FakeExtension } from "./fake-extension";

const SETTLE_MS = 10;

describe.each(Object.values(Backend))("FakeExtension on %s", (backend) => {
  let extension: FakeExtension;
  let background: Context;
  let popup: Context;

  beforeEach(() => {
    extension = new FakeExtension(backend);
    extension.install();
    background = extension.open(ContextKind.Background);
    popup = extension.open(ContextKind.Popup);
  });

  afterEach(() => {
    extension.dispose();
  });

  async function settle() {
    await extension.advance(SETTLE_MS);
  }

  describe("contexts", () => {
    /** Records the context after each kind of wait. */
    async function recordContexts(seen: (Context | undefined)[]) {
      seen.push(extension.current);
      await Promise.resolve();
      seen.push(extension.current);
      await new Promise((resolve) => setTimeout(resolve, 1));
      seen.push(extension.current);
      await firstValueFrom(timer(1));
      seen.push(extension.current);
      await Promise.all([Promise.resolve(), new Promise((resolve) => setTimeout(resolve, 1))]);
      seen.push(extension.current);
    }

    it("keeps the context of code across promises, timers and rxjs", async () => {
      const inBackground: (Context | undefined)[] = [];
      const inPopup: (Context | undefined)[] = [];

      // Both contexts wait at the same time.
      extension.run(background, () => void recordContexts(inBackground));
      extension.run(popup, () => void recordContexts(inPopup));
      await settle();

      // Each one only ever saw itself.
      expect(inBackground).toEqual(Array(5).fill(background));
      expect(inPopup).toEqual(Array(5).fill(popup));
    });

    it("does not leak a context into the test", async () => {
      await extension.run(popup, async () => await Promise.resolve());

      expect(extension.current).toBeUndefined();
    });

    it("keeps the context of a waiter when another context resolves its promise", async () => {
      // The popup waits for a promise.
      let resolve!: () => void;
      const promise = new Promise<void>((resolvePromise) => (resolve = resolvePromise));
      let seen: Context | undefined;
      extension.run(popup, () => void promise.then(() => (seen = extension.current)));

      // The background resolves it.
      extension.run(background, () => resolve());
      await settle();

      expect(seen).toBe(popup);
    });
  });

  // https://developer.chrome.com/docs/extensions/reference/api/storage#event-onChanged
  describe("storage.onChanged", () => {
    let changes: unknown[];

    beforeEach(() => {
      changes = [];
      extension.run(background, () =>
        chrome.storage.local.onChanged.addListener((change) => changes.push(change)),
      );
    });

    function saveInPopup(value: unknown) {
      extension.run(popup, () => chrome.storage.local.set({ key: value }, () => {}));
    }

    function removeInPopup() {
      extension.run(popup, () => chrome.storage.local.remove("key", () => {}));
    }

    it("reports a changed value to every context", async () => {
      saveInPopup("a");
      saveInPopup("b");
      await settle();

      expect(changes).toEqual([
        { key: { newValue: "a" } },
        { key: { oldValue: "a", newValue: "b" } },
      ]);
    });

    it(`${backend === Backend.Firefox ? "reports" : "does not report"} an identical value`, async () => {
      saveInPopup({ nested: ["a"] });
      saveInPopup({ nested: ["a"] });
      await settle();

      expect(changes).toHaveLength(backend === Backend.Firefox ? 2 : 1);
    });

    it("reports a removed key once", async () => {
      saveInPopup("a");
      removeInPopup();
      removeInPopup();
      await settle();

      expect(changes.slice(1)).toEqual([{ key: { oldValue: "a" } }]);
    });
  });

  // https://developer.chrome.com/docs/extensions/develop/concepts/messaging
  describe("runtime.sendMessage", () => {
    /** Sends from the popup. The result fills in once the response arrives. */
    function sendFromPopup(message: unknown) {
      const result: { response?: unknown; error?: string } = {};
      extension.run(popup, () =>
        chrome.runtime.sendMessage(message, (response) => {
          result.response = response;
          result.error = chrome.runtime.lastError?.message;
        }),
      );
      return result;
    }

    it("answers the sender with a copy", async () => {
      // The background answers later.
      const answer = { list: ["a"] };
      extension.run(background, () =>
        chrome.runtime.onMessage.addListener((_message, _sender, respond) => {
          setTimeout(() => respond(answer), 1);
          return true;
        }),
      );

      const result = sendFromPopup({ command: "x" });
      await settle();

      // Equal, but not the same object.
      expect(result.response).toEqual(answer);
      expect(result.response).not.toBe(answer);
    });

    it("sets lastError when only the sender itself listens", async () => {
      const ownListener = jest.fn();
      extension.run(popup, () => chrome.runtime.onMessage.addListener(ownListener));

      const result = sendFromPopup({ command: "x" });
      await settle();

      expect(ownListener).not.toHaveBeenCalled();
      expect(result.error).toContain("Receiving end does not exist");
    });

    it("sets lastError when no receiver answers", async () => {
      extension.run(background, () => chrome.runtime.onMessage.addListener(() => {}));

      const result = sendFromPopup({ command: "x" });
      await settle();

      expect(result.error).toContain("port closed");
    });

    it("delivers paused messages in the order the test picks", async () => {
      const received: string[] = [];
      extension.run(background, () =>
        chrome.runtime.onMessage.addListener((message) => void received.push(message.command)),
      );

      // Two messages wait.
      const messages = extension.pause(Channel.Message);
      sendFromPopup({ command: "first" });
      sendFromPopup({ command: "second" });
      await settle();
      expect(received).toEqual([]);
      expect(messages.waiting).toBe(2);

      // The second one goes first.
      messages.finishNext(1);
      await settle();
      messages.finish();
      await settle();

      expect(received).toEqual(["second", "first"]);
    });
  });

  // https://developer.chrome.com/docs/extensions/develop/concepts/messaging#port-lifetime
  describe("runtime.connect", () => {
    it("carries messages both ways and disconnects when the popup closes", async () => {
      // The background answers every message.
      const events: string[] = [];
      extension.run(background, () =>
        chrome.runtime.onConnect.addListener((port) => {
          port.onMessage.addListener((message) => {
            events.push(`background got ${message}`);
            port.postMessage("pong");
          });
          port.onDisconnect.addListener(() => events.push("disconnected"));
        }),
      );

      // The popup connects, sends one message and closes.
      extension.run(popup, () => {
        const port = chrome.runtime.connect({ name: "p" });
        port.onMessage.addListener((message) => events.push(`popup got ${message}`));
        port.postMessage("ping");
      });
      await settle();
      extension.close(popup);
      await settle();

      expect(events).toEqual(["background got ping", "popup got pong", "disconnected"]);
    });

    it("rejects messages after the other end closed", async () => {
      // The popup is connected to the background.
      extension.run(background, () => chrome.runtime.onConnect.addListener(() => {}));
      const port = extension.run(popup, () => chrome.runtime.connect({ name: "p" }));
      await settle();

      extension.close(background);
      await settle();

      expect(() => extension.run(popup, () => port.postMessage("ping"))).toThrow("disconnected");
    });
  });

  it("stops the timers and listeners of a closed context", async () => {
    // The popup has a timer and a listener.
    const callback = jest.fn();
    extension.run(popup, () => {
      setTimeout(callback, 1);
      chrome.runtime.onMessage.addListener(callback);
    });

    // It closes before either is due.
    extension.close(popup);
    extension.run(background, () => chrome.runtime.sendMessage({ command: "x" }, () => {}));
    await settle();

    expect(callback).not.toHaveBeenCalled();
  });
});
