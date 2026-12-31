import {
  app,
  clipboard,
  ClipboardItem,
  ipcMain,
  type Event,
  type IpcMainInvokeEvent,
} from "electron";

import { clipboards } from "@bitwarden/desktop-napi";

import { isLinux } from "../../main/platform-utils.main";
import { ClipboardWriteMessage } from "../types/clipboard";

import { ClipboardMain } from "./clipboard.main";

jest.mock("electron", () => {
  class MockClipboardItem {
    items: Record<string, string>;

    constructor(items: Record<string, string>) {
      this.items = items;
    }
  }

  return {
    app: {
      on: jest.fn(),
      quit: jest.fn(),
    },
    clipboard: {
      readText: jest.fn(),
      write: jest.fn(),
      writeText: jest.fn(),
    },
    ClipboardItem: MockClipboardItem,
    ipcMain: {
      handle: jest.fn(),
    },
  };
});

jest.mock("@bitwarden/desktop-napi", () => {
  return {
    clipboards: {
      read: jest.fn(),
      write: jest.fn(),
    },
  };
});

jest.mock("../../main/platform-utils.main", () => {
  return {
    isLinux: jest.fn(),
  };
});

const PASSWORD_MANAGER_HINT_MIME =
  'electron application/osclipboard;format="x-kde-passwordManagerHint"';

const flushMicrotasks = async () => {
  for (let index = 0; index < 10; index += 1) {
    await Promise.resolve();
  }
};

const createDeferred = () => {
  let resolve!: () => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });

  return { promise, resolve, reject };
};

const createQuitEvent = () => {
  const preventDefault = jest.fn();
  return {
    event: { preventDefault } as unknown as Event,
    preventDefault,
  };
};

describe("ClipboardMain", () => {
  const mockEvent = {} as IpcMainInvokeEvent;
  let clipboardMain: ClipboardMain;

  const getHandler = (channel: string) => {
    const registration = jest.mocked(ipcMain.handle).mock.calls.find(([name]) => {
      return name === channel;
    });
    if (registration == null) {
      throw new Error(`No handler registered for ${channel}`);
    }
    return registration[1];
  };

  const getBeforeQuitListener = () => {
    const calls = jest.mocked(app.on).mock.calls as ReadonlyArray<[string, unknown]>;
    const registration = calls.find(([eventName]) => {
      return eventName === "before-quit";
    });
    if (registration == null) {
      throw new Error("No before-quit listener registered");
    }
    return registration[1] as (event: Event) => void;
  };

  beforeEach(() => {
    jest.resetAllMocks();
    clipboardMain = new ClipboardMain();
    clipboardMain.init();
  });

  it("initializes lastSavedValue to null and registers listeners and IPC handlers", () => {
    expect(clipboardMain.lastSavedValue).toBeNull();
    expect(app.on).toHaveBeenCalledTimes(1);
    expect(app.on).toHaveBeenCalledWith("before-quit", expect.any(Function));
    expect(ipcMain.handle).toHaveBeenCalledTimes(2);
    expect(ipcMain.handle).toHaveBeenCalledWith("clipboard.read", expect.any(Function));
    expect(ipcMain.handle).toHaveBeenCalledWith("clipboard.write", expect.any(Function));
  });

  describe("IPC write payload validation", () => {
    beforeEach(() => {
      jest.mocked(isLinux).mockReturnValue(true);
    });

    it("rejects null payload without calling clipboard backends", async () => {
      const invalidPayload = null as unknown as ClipboardWriteMessage;

      await expect(getHandler("clipboard.write")(mockEvent, invalidPayload)).rejects.toThrow(
        new TypeError("Invalid clipboard write message: text must be a string"),
      );
      expect(clipboardMain.lastSavedValue).toBeNull();
      expect(clipboard.write).not.toHaveBeenCalled();
      expect(clipboard.writeText).not.toHaveBeenCalled();
      expect(clipboards.write).not.toHaveBeenCalled();
    });

    it("rejects non-string text without mutating lastSavedValue", async () => {
      jest.mocked(clipboard.writeText).mockResolvedValue(undefined);
      await getHandler("clipboard.write")(mockEvent, { text: "existing", password: false });
      const invalidPayload = { text: 123 } as unknown as ClipboardWriteMessage;

      await expect(getHandler("clipboard.write")(mockEvent, invalidPayload)).rejects.toThrow(
        new TypeError("Invalid clipboard write message: text must be a string"),
      );
      expect(clipboardMain.lastSavedValue).toBe("existing");
      expect(clipboard.writeText).toHaveBeenCalledTimes(1);
    });

    it("rejects non-boolean password flag without mutating lastSavedValue", async () => {
      const invalidPayload = { text: "dummy", password: "yes" } as unknown as ClipboardWriteMessage;

      await expect(getHandler("clipboard.write")(mockEvent, invalidPayload)).rejects.toThrow(
        new TypeError("Invalid clipboard write message: password must be a boolean"),
      );
      expect(clipboardMain.lastSavedValue).toBeNull();
      expect(clipboard.write).not.toHaveBeenCalled();
      expect(clipboard.writeText).not.toHaveBeenCalled();
    });
  });

  describe("on Linux", () => {
    beforeEach(() => {
      jest.mocked(isLinux).mockReturnValue(true);
    });

    it("reads clipboard text through Electron clipboard API", async () => {
      jest.mocked(clipboard.readText).mockResolvedValue("sample-value");

      const result = await getHandler("clipboard.read")(mockEvent);

      expect(result).toBe("sample-value");
      expect(clipboard.readText).toHaveBeenCalledTimes(1);
      expect(clipboard.readText).toHaveBeenCalledWith();
      expect(clipboards.read).not.toHaveBeenCalled();
    });

    it("reads empty string through Electron clipboard API", async () => {
      jest.mocked(clipboard.readText).mockResolvedValue("");

      const result = await getHandler("clipboard.read")(mockEvent);

      expect(result).toBe("");
      expect(clipboard.readText).toHaveBeenCalledTimes(1);
      expect(clipboard.readText).toHaveBeenCalledWith();
      expect(clipboards.read).not.toHaveBeenCalled();
    });

    it("propagates errors from Electron clipboard.readText", async () => {
      const error = new Error("read failed");
      jest.mocked(clipboard.readText).mockRejectedValue(error);

      await expect(getHandler("clipboard.read")(mockEvent)).rejects.toBe(error);
      expect(clipboard.readText).toHaveBeenCalledTimes(1);
      expect(clipboard.readText).toHaveBeenCalledWith();
      expect(clipboards.read).not.toHaveBeenCalled();
    });

    it("writes non-password text through Electron clipboard.writeText and resolves undefined", async () => {
      jest.mocked(clipboard.writeText).mockResolvedValue(undefined);
      const message: ClipboardWriteMessage = { text: "dummy-user", password: false };

      const result = await getHandler("clipboard.write")(mockEvent, message);

      expect(result).toBeUndefined();
      expect(clipboardMain.lastSavedValue).toBe("dummy-user");
      expect(clipboard.writeText).toHaveBeenCalledTimes(1);
      expect(clipboard.writeText).toHaveBeenCalledWith("dummy-user");
      expect(clipboard.write).not.toHaveBeenCalled();
      expect(clipboards.write).not.toHaveBeenCalled();
    });

    it("defaults password flag to false when omitted", async () => {
      jest.mocked(clipboard.writeText).mockResolvedValue(undefined);
      const message: ClipboardWriteMessage = { text: "dummy-note" };

      await getHandler("clipboard.write")(mockEvent, message);

      expect(clipboardMain.lastSavedValue).toBe("dummy-note");
      expect(clipboard.writeText).toHaveBeenCalledTimes(1);
      expect(clipboard.writeText).toHaveBeenCalledWith("dummy-note");
      expect(clipboard.write).not.toHaveBeenCalled();
      expect(clipboards.write).not.toHaveBeenCalled();
    });

    it("writes password text with x-kde-passwordManagerHint via ClipboardItem", async () => {
      jest.mocked(clipboard.write).mockResolvedValue(undefined);
      const message: ClipboardWriteMessage = { text: "dummy-secret", password: true };

      const result = await getHandler("clipboard.write")(mockEvent, message);

      expect(result).toBeUndefined();
      expect(clipboardMain.lastSavedValue).toBe("dummy-secret");
      expect(clipboard.write).toHaveBeenCalledTimes(1);
      expect(clipboard.write).toHaveBeenCalledWith([
        new ClipboardItem({
          "text/plain": "dummy-secret",
          [PASSWORD_MANAGER_HINT_MIME]: "secret",
        }),
      ]);
      expect(clipboard.writeText).not.toHaveBeenCalled();
      expect(clipboards.write).not.toHaveBeenCalled();
    });

    it("writes single-character, whitespace, and Unicode multiline passwords with hint", async () => {
      jest.mocked(clipboard.write).mockResolvedValue(undefined);
      const values = ["a", "   ", "pässw🔒rd\nline2"];

      for (const value of values) {
        await getHandler("clipboard.write")(mockEvent, { text: value, password: true });
      }

      expect(clipboard.write).toHaveBeenCalledTimes(3);
      expect(clipboard.write).toHaveBeenNthCalledWith(1, [
        new ClipboardItem({ "text/plain": "a", [PASSWORD_MANAGER_HINT_MIME]: "secret" }),
      ]);
      expect(clipboard.write).toHaveBeenNthCalledWith(2, [
        new ClipboardItem({ "text/plain": "   ", [PASSWORD_MANAGER_HINT_MIME]: "secret" }),
      ]);
      expect(clipboard.write).toHaveBeenNthCalledWith(3, [
        new ClipboardItem({
          "text/plain": "pässw🔒rd\nline2",
          [PASSWORD_MANAGER_HINT_MIME]: "secret",
        }),
      ]);
      expect(clipboardMain.lastSavedValue).toBe("pässw🔒rd\nline2");
    });

    it("writes empty string with password true using writeText and resets lastSavedValue to null", async () => {
      jest.mocked(clipboard.write).mockResolvedValue(undefined);
      jest.mocked(clipboard.writeText).mockResolvedValue(undefined);
      await getHandler("clipboard.write")(mockEvent, { text: "dummy-secret", password: true });

      await getHandler("clipboard.write")(mockEvent, { text: "", password: true });

      expect(clipboardMain.lastSavedValue).toBeNull();
      expect(clipboard.writeText).toHaveBeenCalledTimes(1);
      expect(clipboard.writeText).toHaveBeenCalledWith("");
      expect(clipboards.write).not.toHaveBeenCalled();
    });

    it("writes empty string with password false using writeText and resets lastSavedValue to null", async () => {
      jest.mocked(clipboard.writeText).mockResolvedValue(undefined);
      await getHandler("clipboard.write")(mockEvent, { text: "dummy-user", password: false });

      await getHandler("clipboard.write")(mockEvent, { text: "", password: false });

      expect(clipboardMain.lastSavedValue).toBeNull();
      expect(clipboard.writeText).toHaveBeenNthCalledWith(2, "");
      expect(clipboard.write).not.toHaveBeenCalled();
      expect(clipboards.write).not.toHaveBeenCalled();
    });

    it("propagates errors from Electron clipboard.write without overwriting lastSavedValue", async () => {
      const error = new Error("write failed");
      jest.mocked(clipboard.write).mockResolvedValueOnce(undefined).mockRejectedValueOnce(error);
      await getHandler("clipboard.write")(mockEvent, { text: "first-secret", password: true });

      await expect(
        getHandler("clipboard.write")(mockEvent, { text: "failed-secret", password: true }),
      ).rejects.toBe(error);
      expect(clipboardMain.lastSavedValue).toBe("first-secret");
      expect(clipboard.write).toHaveBeenCalledTimes(2);
      expect(clipboard.write).toHaveBeenNthCalledWith(2, [
        new ClipboardItem({
          "text/plain": "failed-secret",
          [PASSWORD_MANAGER_HINT_MIME]: "secret",
        }),
      ]);
      expect(clipboard.writeText).not.toHaveBeenCalled();
      expect(clipboards.write).not.toHaveBeenCalled();
    });

    it("propagates errors from Electron clipboard.writeText without overwriting lastSavedValue", async () => {
      const error = new Error("writeText failed");
      jest
        .mocked(clipboard.writeText)
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(error);
      await getHandler("clipboard.write")(mockEvent, { text: "first-user", password: false });

      await expect(
        getHandler("clipboard.write")(mockEvent, { text: "failed-user", password: false }),
      ).rejects.toBe(error);
      expect(clipboardMain.lastSavedValue).toBe("first-user");
      expect(clipboard.writeText).toHaveBeenCalledTimes(2);
      expect(clipboard.writeText).toHaveBeenNthCalledWith(2, "failed-user");
      expect(clipboard.write).not.toHaveBeenCalled();
      expect(clipboards.write).not.toHaveBeenCalled();
    });

    it("serializes overlapping writes in FIFO order and keeps subsequent writes running after rejection", async () => {
      const firstWrite = createDeferred();
      const secondWrite = createDeferred();
      const firstError = new Error("first failed");
      jest
        .mocked(clipboard.writeText)
        .mockImplementationOnce(() => {
          return firstWrite.promise;
        })
        .mockImplementationOnce(() => {
          return secondWrite.promise;
        });

      const firstPromise = getHandler("clipboard.write")(mockEvent, {
        text: "first",
        password: false,
      });
      const secondPromise = getHandler("clipboard.write")(mockEvent, {
        text: "second",
        password: false,
      });

      await flushMicrotasks();
      expect(clipboard.writeText).toHaveBeenCalledTimes(1);
      expect(clipboard.writeText).toHaveBeenNthCalledWith(1, "first");

      firstWrite.reject(firstError);
      await expect(firstPromise).rejects.toBe(firstError);
      await flushMicrotasks();

      expect(clipboard.writeText).toHaveBeenCalledTimes(2);
      expect(clipboard.writeText).toHaveBeenNthCalledWith(2, "second");

      secondWrite.resolve();
      await secondPromise;
      expect(clipboardMain.lastSavedValue).toBe("second");
    });

    it("does not prevent quit when lastSavedValue is null and no writes are pending", () => {
      const { event, preventDefault } = createQuitEvent();

      getBeforeQuitListener()(event);

      expect(preventDefault).not.toHaveBeenCalled();
      expect(app.quit).not.toHaveBeenCalled();
      expect(clipboard.readText).not.toHaveBeenCalled();
      expect(clipboard.writeText).not.toHaveBeenCalled();
      expect(clipboard.write).not.toHaveBeenCalled();
      expect(clipboards.read).not.toHaveBeenCalled();
      expect(clipboards.write).not.toHaveBeenCalled();
    });

    it("prevents quit, clears matching clipboard, resets lastSavedValue, re-quits, and ignores re-entry", async () => {
      jest.mocked(clipboard.write).mockResolvedValue(undefined);
      jest.mocked(clipboard.readText).mockResolvedValue("dummy-secret");
      jest.mocked(clipboard.writeText).mockResolvedValue(undefined);
      await getHandler("clipboard.write")(mockEvent, { text: "dummy-secret", password: true });
      const firstQuit = createQuitEvent();
      const reentrantQuit = createQuitEvent();

      getBeforeQuitListener()(firstQuit.event);
      getBeforeQuitListener()(reentrantQuit.event);
      await flushMicrotasks();

      expect(firstQuit.preventDefault).toHaveBeenCalledTimes(1);
      expect(reentrantQuit.preventDefault).not.toHaveBeenCalled();
      expect(clipboard.readText).toHaveBeenCalledTimes(1);
      expect(clipboard.readText).toHaveBeenCalledWith();
      expect(clipboard.writeText).toHaveBeenCalledTimes(1);
      expect(clipboard.writeText).toHaveBeenCalledWith("");
      expect(clipboardMain.lastSavedValue).toBeNull();
      expect(app.quit).toHaveBeenCalledTimes(1);
      expect(clipboards.read).not.toHaveBeenCalled();
      expect(clipboards.write).not.toHaveBeenCalled();
    });

    it("keeps clipboard on before-quit when value differs by whitespace", async () => {
      jest.mocked(clipboard.write).mockResolvedValue(undefined);
      jest.mocked(clipboard.readText).mockResolvedValue("dummy-secret ");
      await getHandler("clipboard.write")(mockEvent, { text: "dummy-secret", password: true });
      const { event, preventDefault } = createQuitEvent();

      getBeforeQuitListener()(event);
      await flushMicrotasks();

      expect(preventDefault).toHaveBeenCalledTimes(1);
      expect(clipboard.readText).toHaveBeenCalledTimes(1);
      expect(clipboard.writeText).not.toHaveBeenCalled();
      expect(clipboardMain.lastSavedValue).toBeNull();
      expect(app.quit).toHaveBeenCalledTimes(1);
      expect(clipboards.read).not.toHaveBeenCalled();
      expect(clipboards.write).not.toHaveBeenCalled();
    });

    it("tracks only the latest value across sequential writes on before-quit", async () => {
      jest.mocked(clipboard.write).mockResolvedValue(undefined);
      jest.mocked(clipboard.writeText).mockResolvedValue(undefined);
      jest.mocked(clipboard.readText).mockResolvedValue("first-secret");
      await getHandler("clipboard.write")(mockEvent, { text: "first-secret", password: true });
      await getHandler("clipboard.write")(mockEvent, { text: "second-user", password: false });
      const { event, preventDefault } = createQuitEvent();

      getBeforeQuitListener()(event);
      await flushMicrotasks();

      expect(preventDefault).toHaveBeenCalledTimes(1);
      expect(clipboard.readText).toHaveBeenCalledTimes(1);
      expect(clipboard.writeText).toHaveBeenCalledTimes(1);
      expect(clipboard.writeText).toHaveBeenCalledWith("second-user");
      expect(app.quit).toHaveBeenCalledTimes(1);
    });

    it("waits for an in-flight write before checking and clearing on before-quit", async () => {
      const deferredWrite = createDeferred();
      jest.mocked(clipboard.write).mockImplementationOnce(() => {
        return deferredWrite.promise;
      });
      jest.mocked(clipboard.readText).mockResolvedValue("pending-secret");
      jest.mocked(clipboard.writeText).mockResolvedValue(undefined);
      const writePromise = getHandler("clipboard.write")(mockEvent, {
        text: "pending-secret",
        password: true,
      });
      const { event, preventDefault } = createQuitEvent();

      getBeforeQuitListener()(event);
      await flushMicrotasks();

      expect(preventDefault).toHaveBeenCalledTimes(1);
      expect(clipboard.readText).not.toHaveBeenCalled();
      expect(app.quit).not.toHaveBeenCalled();

      deferredWrite.resolve();
      await writePromise;
      await flushMicrotasks();

      expect(clipboard.readText).toHaveBeenCalledTimes(1);
      expect(clipboard.writeText).toHaveBeenCalledTimes(1);
      expect(clipboard.writeText).toHaveBeenCalledWith("");
      expect(clipboardMain.lastSavedValue).toBeNull();
      expect(app.quit).toHaveBeenCalledTimes(1);
    });

    it("still clears an earlier secret on before-quit when a later queued write rejects", async () => {
      const secondWriteError = new Error("second failed");
      jest
        .mocked(clipboard.write)
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(secondWriteError);
      jest.mocked(clipboard.readText).mockResolvedValue("first-secret");
      jest.mocked(clipboard.writeText).mockResolvedValue(undefined);
      await getHandler("clipboard.write")(mockEvent, { text: "first-secret", password: true });
      const failingWrite = getHandler("clipboard.write")(mockEvent, {
        text: "second-secret",
        password: true,
      });
      const { event, preventDefault } = createQuitEvent();

      getBeforeQuitListener()(event);
      await expect(failingWrite).rejects.toBe(secondWriteError);
      await flushMicrotasks();

      expect(preventDefault).toHaveBeenCalledTimes(1);
      expect(clipboard.readText).toHaveBeenCalledTimes(1);
      expect(clipboard.writeText).toHaveBeenCalledTimes(1);
      expect(clipboard.writeText).toHaveBeenCalledWith("");
      expect(clipboardMain.lastSavedValue).toBeNull();
      expect(app.quit).toHaveBeenCalledTimes(1);
    });

    it("resets lastSavedValue and still quits when clipboard.readText rejects during before-quit", async () => {
      jest.mocked(clipboard.write).mockResolvedValue(undefined);
      jest.mocked(clipboard.readText).mockRejectedValue(new Error("read failed"));
      await getHandler("clipboard.write")(mockEvent, { text: "dummy-secret", password: true });
      const { event, preventDefault } = createQuitEvent();

      getBeforeQuitListener()(event);
      await flushMicrotasks();

      expect(preventDefault).toHaveBeenCalledTimes(1);
      expect(clipboard.writeText).not.toHaveBeenCalled();
      expect(clipboardMain.lastSavedValue).toBeNull();
      expect(app.quit).toHaveBeenCalledTimes(1);
    });

    it("resets lastSavedValue and still quits when clipboard.writeText rejects during before-quit", async () => {
      jest.mocked(clipboard.write).mockResolvedValue(undefined);
      jest.mocked(clipboard.readText).mockResolvedValue("dummy-secret");
      jest.mocked(clipboard.writeText).mockRejectedValue(new Error("clear failed"));
      await getHandler("clipboard.write")(mockEvent, { text: "dummy-secret", password: true });
      const { event, preventDefault } = createQuitEvent();

      getBeforeQuitListener()(event);
      await flushMicrotasks();

      expect(preventDefault).toHaveBeenCalledTimes(1);
      expect(clipboard.writeText).toHaveBeenCalledWith("");
      expect(clipboardMain.lastSavedValue).toBeNull();
      expect(app.quit).toHaveBeenCalledTimes(1);
    });
  });

  describe("on non-Linux platforms", () => {
    beforeEach(() => {
      jest.mocked(isLinux).mockReturnValue(false);
    });

    it("reads clipboard through native clipboards module", async () => {
      jest.mocked(clipboards.read).mockResolvedValue("native-value");

      const result = await getHandler("clipboard.read")(mockEvent);

      expect(result).toBe("native-value");
      expect(clipboards.read).toHaveBeenCalledTimes(1);
      expect(clipboards.read).toHaveBeenCalledWith();
      expect(clipboard.readText).not.toHaveBeenCalled();
    });

    it("reads empty string through native clipboards module", async () => {
      jest.mocked(clipboards.read).mockResolvedValue("");

      const result = await getHandler("clipboard.read")(mockEvent);

      expect(result).toBe("");
      expect(clipboards.read).toHaveBeenCalledTimes(1);
      expect(clipboards.read).toHaveBeenCalledWith();
      expect(clipboard.readText).not.toHaveBeenCalled();
    });

    it("propagates errors from native clipboards.read", async () => {
      const error = new Error("native read failed");
      jest.mocked(clipboards.read).mockRejectedValue(error);

      await expect(getHandler("clipboard.read")(mockEvent)).rejects.toBe(error);
      expect(clipboards.read).toHaveBeenCalledTimes(1);
      expect(clipboards.read).toHaveBeenCalledWith();
      expect(clipboard.readText).not.toHaveBeenCalled();
    });

    it("writes password text through native clipboards module and resolves undefined", async () => {
      jest.mocked(clipboards.write).mockResolvedValue(undefined);
      const message: ClipboardWriteMessage = { text: "native-secret", password: true };

      const result = await getHandler("clipboard.write")(mockEvent, message);

      expect(result).toBeUndefined();
      expect(clipboardMain.lastSavedValue).toBe("native-secret");
      expect(clipboards.write).toHaveBeenCalledTimes(1);
      expect(clipboards.write).toHaveBeenCalledWith("native-secret", true);
      expect(clipboard.write).not.toHaveBeenCalled();
      expect(clipboard.writeText).not.toHaveBeenCalled();
    });

    it("writes non-password text with explicit password false through native clipboards module", async () => {
      jest.mocked(clipboards.write).mockResolvedValue(undefined);
      const message: ClipboardWriteMessage = { text: "native-user", password: false };

      await getHandler("clipboard.write")(mockEvent, message);

      expect(clipboardMain.lastSavedValue).toBe("native-user");
      expect(clipboards.write).toHaveBeenCalledTimes(1);
      expect(clipboards.write).toHaveBeenCalledWith("native-user", false);
      expect(clipboard.write).not.toHaveBeenCalled();
      expect(clipboard.writeText).not.toHaveBeenCalled();
    });

    it("defaults password flag to false for native clipboards write", async () => {
      jest.mocked(clipboards.write).mockResolvedValue(undefined);
      const message: ClipboardWriteMessage = { text: "native-user" };

      await getHandler("clipboard.write")(mockEvent, message);

      expect(clipboardMain.lastSavedValue).toBe("native-user");
      expect(clipboards.write).toHaveBeenCalledTimes(1);
      expect(clipboards.write).toHaveBeenCalledWith("native-user", false);
      expect(clipboard.write).not.toHaveBeenCalled();
      expect(clipboard.writeText).not.toHaveBeenCalled();
    });

    it("forwards empty string with password true and resets lastSavedValue to null", async () => {
      jest.mocked(clipboards.write).mockResolvedValue(undefined);
      await getHandler("clipboard.write")(mockEvent, { text: "native-secret", password: true });

      await getHandler("clipboard.write")(mockEvent, { text: "", password: true });

      expect(clipboardMain.lastSavedValue).toBeNull();
      expect(clipboards.write).toHaveBeenNthCalledWith(2, "", true);
    });

    it("propagates errors from native clipboards.write without overwriting lastSavedValue", async () => {
      const error = new Error("native write failed");
      jest.mocked(clipboards.write).mockResolvedValueOnce(undefined).mockRejectedValueOnce(error);
      await getHandler("clipboard.write")(mockEvent, { text: "first-native", password: true });

      await expect(
        getHandler("clipboard.write")(mockEvent, { text: "failed-native", password: true }),
      ).rejects.toBe(error);
      expect(clipboardMain.lastSavedValue).toBe("first-native");
      expect(clipboards.write).toHaveBeenCalledTimes(2);
      expect(clipboards.write).toHaveBeenNthCalledWith(2, "failed-native", true);
      expect(clipboard.write).not.toHaveBeenCalled();
      expect(clipboard.writeText).not.toHaveBeenCalled();
    });

    it("does not prevent quit when lastSavedValue is null on non-Linux platforms", () => {
      const { event, preventDefault } = createQuitEvent();

      getBeforeQuitListener()(event);

      expect(preventDefault).not.toHaveBeenCalled();
      expect(app.quit).not.toHaveBeenCalled();
      expect(clipboards.read).not.toHaveBeenCalled();
      expect(clipboards.write).not.toHaveBeenCalled();
    });

    it("clears clipboard via native clipboards module on before-quit when matching", async () => {
      jest.mocked(clipboards.write).mockResolvedValue(undefined);
      jest.mocked(clipboards.read).mockResolvedValue("native-secret");
      await getHandler("clipboard.write")(mockEvent, { text: "native-secret", password: true });
      const { event, preventDefault } = createQuitEvent();

      getBeforeQuitListener()(event);
      await flushMicrotasks();

      expect(preventDefault).toHaveBeenCalledTimes(1);
      expect(clipboards.read).toHaveBeenCalledTimes(1);
      expect(clipboards.read).toHaveBeenCalledWith();
      expect(clipboards.write).toHaveBeenCalledTimes(2);
      expect(clipboards.write).toHaveBeenNthCalledWith(2, "", false);
      expect(clipboardMain.lastSavedValue).toBeNull();
      expect(app.quit).toHaveBeenCalledTimes(1);
      expect(clipboard.readText).not.toHaveBeenCalled();
      expect(clipboard.write).not.toHaveBeenCalled();
      expect(clipboard.writeText).not.toHaveBeenCalled();
    });

    it("keeps clipboard on before-quit when native read differs from lastSavedValue", async () => {
      jest.mocked(clipboards.write).mockResolvedValue(undefined);
      jest.mocked(clipboards.read).mockResolvedValue("something-else");
      await getHandler("clipboard.write")(mockEvent, { text: "native-secret", password: true });
      const { event, preventDefault } = createQuitEvent();

      getBeforeQuitListener()(event);
      await flushMicrotasks();

      expect(preventDefault).toHaveBeenCalledTimes(1);
      expect(clipboards.read).toHaveBeenCalledTimes(1);
      expect(clipboards.write).toHaveBeenCalledTimes(1);
      expect(clipboardMain.lastSavedValue).toBeNull();
      expect(app.quit).toHaveBeenCalledTimes(1);
      expect(clipboard.readText).not.toHaveBeenCalled();
      expect(clipboard.write).not.toHaveBeenCalled();
      expect(clipboard.writeText).not.toHaveBeenCalled();
    });

    it("resets lastSavedValue and still quits when clipboards.read rejects during before-quit", async () => {
      jest.mocked(clipboards.write).mockResolvedValue(undefined);
      jest.mocked(clipboards.read).mockRejectedValue(new Error("native read failed"));
      await getHandler("clipboard.write")(mockEvent, { text: "native-secret", password: true });
      const { event, preventDefault } = createQuitEvent();

      getBeforeQuitListener()(event);
      await flushMicrotasks();

      expect(preventDefault).toHaveBeenCalledTimes(1);
      expect(clipboards.write).toHaveBeenCalledTimes(1);
      expect(clipboardMain.lastSavedValue).toBeNull();
      expect(app.quit).toHaveBeenCalledTimes(1);
    });
  });
});
