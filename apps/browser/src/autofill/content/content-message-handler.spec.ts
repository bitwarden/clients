import { mock } from "jest-mock-extended";

import { VaultMessages } from "@bitwarden/common/vault/enums/vault-messages.enum";

import { postWindowMessage, sendMockExtensionMessage } from "../spec/testing-utils";
import { EventSecurity } from "../utils/event-security";

describe("ContentMessageHandler", () => {
  const sendMessageSpy = jest.spyOn(chrome.runtime, "sendMessage");
  let portOnDisconnectAddListenerCallback: CallableFunction;
  chrome.runtime.connect = jest.fn(() =>
    mock<chrome.runtime.Port>({
      onDisconnect: {
        addListener: jest.fn((callback) => {
          portOnDisconnectAddListenerCallback = callback;
        }),
        removeListener: jest.fn(),
      },
    }),
  );

  const stubInstallCheckResponse = (result: boolean) => {
    sendMessageSpy.mockImplementation((...args: unknown[]) => {
      const callback = args.find(
        (arg): arg is (response: { result: boolean }) => void => typeof arg === "function",
      );
      callback?.({ result });
    });
  };

  beforeEach(() => {
    jest.spyOn(EventSecurity, "isEventTrusted").mockReturnValue(true);
    // FIXME: Remove when updating file. Eslint update
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require("./content-message-handler");
  });

  afterEach(() => {
    sendMessageSpy.mockReset();
    jest.resetModules();
    jest.clearAllMocks();
  });

  describe("handled web vault extension response", () => {
    it("forwards the install check to the background with the page referrer", () => {
      postWindowMessage(
        { command: VaultMessages.checkBwInstalled },
        "https://vault.bitwarden.com/",
        window,
      );

      expect(sendMessageSpy).toHaveBeenCalledWith(
        {
          command: VaultMessages.checkBwInstalled,
          referrer: "vault.bitwarden.com",
        },
        expect.any(Function),
      );
    });

    it("posts hasBwInstalled when the background confirms a vault host", () => {
      const mockPostMessage = jest.fn();
      window.postMessage = mockPostMessage;
      stubInstallCheckResponse(true);

      postWindowMessage(
        { command: VaultMessages.checkBwInstalled },
        "https://vault.bitwarden.com/",
        window,
      );

      expect(mockPostMessage).toHaveBeenCalledWith({
        command: VaultMessages.HasBwInstalled,
      });
    });

    it("does not post hasBwInstalled when the background rejects the host", () => {
      const mockPostMessage = jest.fn();
      window.postMessage = mockPostMessage;
      stubInstallCheckResponse(false);

      postWindowMessage(
        { command: VaultMessages.checkBwInstalled },
        "https://example.com/",
        window,
      );

      expect(mockPostMessage).not.toHaveBeenCalled();
    });
  });

  describe("handled window messages", () => {
    it("ignores messages from other sources", () => {
      postWindowMessage({ command: "authResult" }, "https://localhost/", null);

      expect(sendMessageSpy).not.toHaveBeenCalled();
    });

    it("ignores messages without a command", () => {
      postWindowMessage({});

      expect(sendMessageSpy).not.toHaveBeenCalled();
    });

    it("sends an authResult message", () => {
      postWindowMessage(
        { command: "authResult", lastpass: true, code: "code", state: "state" },
        "https://localhost/",
        window,
      );

      expect(sendMessageSpy).toHaveBeenCalledWith({
        command: "authResult",
        code: "code",
        state: "state",
        lastpass: true,
        referrer: "localhost",
      });
    });

    it("sends a webAuthnResult message", () => {
      postWindowMessage(
        { command: "webAuthnResult", data: "data", remember: true },
        "https://localhost/",
        window,
      );

      expect(sendMessageSpy).toHaveBeenCalledWith({
        command: "webAuthnResult",
        data: "data",
        remember: true,
        referrer: "localhost",
      });
    });

    it("sends a duoResult message", () => {
      const mockCode = "mockCode";
      const command = "duoResult";

      postWindowMessage({ command: command, code: mockCode }, "https://localhost/", window);

      expect(sendMessageSpy).toHaveBeenCalledWith({
        command: command,
        code: mockCode,
        referrer: "localhost",
      });
    });
  });

  describe("handled extension messages", () => {
    it("ignores the message to the extension background if it is not present in the forwardCommands list", () => {
      sendMockExtensionMessage({ command: "someOtherCommand" });

      expect(sendMessageSpy).not.toHaveBeenCalled();
    });

    it("forwards the message to the extension background if it is present in the forwardCommands list", () => {
      const forwardCommands = ["bgUnlockPopoutOpened", "addedCipher"];

      forwardCommands.forEach((command) => {
        sendMockExtensionMessage({ command });

        expect(sendMessageSpy).toHaveBeenCalledWith({ command });
      });

      expect(sendMessageSpy).toHaveBeenCalledTimes(forwardCommands.length);
    });

    it("does not relay the locked vault retry commands", () => {
      // Both carry a `commandToRetry` that names the tab receiving the retried autofill.
      // Relaying them makes that payload authorable by anything that can reach this script,
      // so the background publishes and consumes them intraprocess instead.
      ["addToLockedVaultPendingNotifications", "unlockCompleted"].forEach((command) => {
        sendMockExtensionMessage({ command });
      });

      expect(sendMessageSpy).not.toHaveBeenCalled();
    });
  });

  describe("extension disconnect action", () => {
    it("removes the window message listener and the extension message listener", () => {
      const removeEventListenerSpy = jest.spyOn(window, "removeEventListener");

      portOnDisconnectAddListenerCallback(mock<chrome.runtime.Port>());

      expect(removeEventListenerSpy).toHaveBeenCalledTimes(1);
      expect(removeEventListenerSpy).toHaveBeenCalledWith("message", expect.any(Function));
      expect(chrome.runtime.onMessage.removeListener).toHaveBeenCalledTimes(1);
      expect(chrome.runtime.onMessage.removeListener).toHaveBeenCalledWith(expect.any(Function));
    });
  });

  describe("pagehide and pageshow", () => {
    it("removes the extension message listener on pagehide and restores it on pageshow", () => {
      const { EventSecurity: LoadedEventSecurity } = jest.requireActual("../utils/event-security");
      jest.spyOn(LoadedEventSecurity, "isEventTrusted").mockReturnValue(true);
      const addListenerMock = chrome.runtime.onMessage.addListener as jest.Mock;
      const extensionMessageListener = addListenerMock.mock.calls.at(-1)[0];

      window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
      expect(chrome.runtime.onMessage.removeListener).toHaveBeenCalledWith(
        extensionMessageListener,
      );

      addListenerMock.mockClear();
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
      expect(chrome.runtime.onMessage.addListener).toHaveBeenCalledWith(extensionMessageListener);
    });
  });
});
