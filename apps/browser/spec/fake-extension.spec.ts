import { firstValueFrom, timer } from "rxjs";

import { Backend, Channel, Context, ContextKind, FakeExtension } from "./fake-extension.spec-util";

const BACKENDS = Object.values(Backend);
const SETTLE_MS = 10;

describe.each(BACKENDS)("FakeExtension on %s", (backend) => {
  let extension: FakeExtension;
  let background: Context;
  let popup: Context;

  beforeEach(() => {
    extension = new FakeExtension(backend);
    extension.install();
    background = extension.open(ContextKind.Background);
    popup = extension.open(ContextKind.Popup);
  });

  afterEach(() => extension.dispose());

  const settle = () => extension.advance(SETTLE_MS);

  describe("contexts", () => {
    const trace = async (seen: (Context | undefined)[]) => {
      seen.push(extension.current);
      await Promise.resolve();
      seen.push(extension.current);
      await new Promise((resolve) => setTimeout(resolve, 1));
      seen.push(extension.current);
      await firstValueFrom(timer(1));
      seen.push(extension.current);
      await Promise.all([Promise.resolve(), new Promise((resolve) => setTimeout(resolve, 1))]);
      seen.push(extension.current);
    };

    it("stay with their code across promises, timers and rxjs", async () => {
      const inBackground: (Context | undefined)[] = [];
      const inPopup: (Context | undefined)[] = [];

      extension.run(background, () => void trace(inBackground));
      extension.run(popup, () => void trace(inPopup));
      await settle();

      expect(inBackground).toEqual(Array(5).fill(background));
      expect(inPopup).toEqual(Array(5).fill(popup));
    });

    it("do not leak into the test", async () => {
      await extension.run(popup, async () => await Promise.resolve());

      expect(extension.current).toBeUndefined();
    });

    it("stay with a waiter when another context resolves its promise", async () => {
      let resolve!: () => void;
      const gate = new Promise<void>((r) => (resolve = r));
      let seen: Context | undefined;
      extension.run(popup, () => void gate.then(() => (seen = extension.current)));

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

    const save = (value: unknown) =>
      extension.run(popup, () => chrome.storage.local.set({ key: value }, () => {}));

    it("reports a changed value to every context", async () => {
      save("a");
      save("b");
      await settle();

      expect(changes).toEqual([
        { key: { newValue: "a" } },
        { key: { oldValue: "a", newValue: "b" } },
      ]);
    });

    it(`${backend === Backend.Firefox ? "reports" : "does not report"} an identical value`, async () => {
      save({ nested: ["a"] });
      save({ nested: ["a"] });
      await settle();

      expect(changes).toHaveLength(backend === Backend.Firefox ? 2 : 1);
    });

    it("reports a removed key once", async () => {
      save("a");
      const remove = () => extension.run(popup, () => chrome.storage.local.remove("key", () => {}));
      remove();
      remove();
      await settle();

      expect(changes.slice(1)).toEqual([{ key: { oldValue: "a" } }]);
    });
  });

  // https://developer.chrome.com/docs/extensions/develop/concepts/messaging
  describe("runtime.sendMessage", () => {
    const send = (message: unknown) => {
      const result: { response?: unknown; error?: string } = {};
      extension.run(popup, () =>
        chrome.runtime.sendMessage(message, (response) => {
          result.response = response;
          result.error = chrome.runtime.lastError?.message;
        }),
      );
      return result;
    };

    it("answers the sender with a copy", async () => {
      const answer = { list: ["a"] };
      extension.run(background, () =>
        chrome.runtime.onMessage.addListener((_message, _sender, respond) => {
          setTimeout(() => respond(answer), 1);
          return true;
        }),
      );
      const result = send({ command: "x" });
      await settle();

      expect(result.response).toEqual(answer);
      expect(result.response).not.toBe(answer);
    });

    it("sets lastError without a receiver, the sender's own listeners included", async () => {
      const own = jest.fn();
      extension.run(popup, () => chrome.runtime.onMessage.addListener(own));

      const result = send({ command: "x" });
      await settle();

      expect(own).not.toHaveBeenCalled();
      expect(result.error).toContain("Receiving end does not exist");
    });

    it("sets lastError when no receiver answers", async () => {
      extension.run(background, () => chrome.runtime.onMessage.addListener(() => {}));

      const result = send({ command: "x" });
      await settle();

      expect(result.error).toContain("port closed");
    });

    it("holds deliveries and releases them in any order", async () => {
      const received: string[] = [];
      extension.run(background, () =>
        chrome.runtime.onMessage.addListener((message) => void received.push(message.command)),
      );
      extension.hold(Channel.Message);
      send({ command: "first" });
      send({ command: "second" });
      await settle();
      expect(received).toEqual([]);
      expect(extension.pending(Channel.Message)).toBe(2);

      extension.releaseNext(Channel.Message, 1);
      await settle();
      extension.release(Channel.Message);
      await settle();

      expect(received).toEqual(["second", "first"]);
    });
  });

  // https://developer.chrome.com/docs/extensions/develop/concepts/messaging#port-lifetime
  describe("runtime.connect", () => {
    it("carries messages both ways and disconnects when the popup closes", async () => {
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
      extension.run(background, () => chrome.runtime.onConnect.addListener(() => {}));
      const port = extension.run(popup, () => chrome.runtime.connect({ name: "p" }));
      await settle();
      extension.close(background);
      await settle();

      expect(() => extension.run(popup, () => port.postMessage("ping"))).toThrow("disconnected");
    });
  });

  it("stops the timers and listeners of a closed context", async () => {
    const ran = jest.fn();
    extension.run(popup, () => {
      setTimeout(ran, 1);
      chrome.runtime.onMessage.addListener(ran);
    });

    extension.close(popup);
    extension.run(background, () => chrome.runtime.sendMessage({ command: "x" }, () => {}));
    await settle();

    expect(ran).not.toHaveBeenCalled();
  });
});
