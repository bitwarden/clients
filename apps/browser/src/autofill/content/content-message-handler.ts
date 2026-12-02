import { ExtensionPageUrls } from "@bitwarden/common/vault/enums";
import { VaultMessages } from "@bitwarden/common/vault/enums/vault-messages.enum";

import { EventSecurity } from "../utils/event-security";

import {
  ContentMessageWindowData,
  ContentMessageWindowEventHandlers,
} from "./abstractions/content-message-handler";

/**
 * Handlers for window messages from the content script.
 * NOTE: These handlers should be above the event listener to ensure they are defined before being used.
 */
const windowMessageHandlers: ContentMessageWindowEventHandlers = {
  authResult: ({ data, referrer }: { data: any; referrer: string }) =>
    handleAuthResultMessage(data, referrer),
  webAuthnResult: ({ data, referrer }: { data: any; referrer: string }) =>
    handleWebAuthnResultMessage(data, referrer),
  [VaultMessages.checkBwInstalled]: ({ referrer }) => handleExtensionInstallCheck(referrer),
  duoResult: ({ data, referrer }: { data: any; referrer: string }) =>
    handleDuoResultMessage(data, referrer),
  [VaultMessages.OpenAtRiskPasswords]: () => handleOpenAtRiskPasswordsMessage(),
  [VaultMessages.OpenBrowserExtensionToUrl]: ({ data }) =>
    handleOpenBrowserExtensionToUrlMessage(data),
};

/**
 * IMPORTANT: Safari seems to have a bug where it doesn't properly handle
 * window message events from content scripts when the listener these events
 * is registered within a class. This is why these listeners are registered
 * at the top level of this file.
 */
window.addEventListener("message", handleWindowMessageEvent, false);
chrome.runtime.onMessage.addListener(handleExtensionMessage);
setupExtensionDisconnectAction(() => {
  window.removeEventListener("message", handleWindowMessageEvent);
  chrome.runtime.onMessage.removeListener(handleExtensionMessage);
});

// Safari keeps the page in memory while a runtime.onMessage listener is registered
// https://bugs.webkit.org/show_bug.cgi?id=325706
window.addEventListener("pagehide", (event) => {
  if (EventSecurity.isEventTrusted(event)) {
    chrome.runtime.onMessage.removeListener(handleExtensionMessage);
  }
});

window.addEventListener("pageshow", (event) => {
  if (EventSecurity.isEventTrusted(event) && event.persisted) {
    chrome.runtime.onMessage.addListener(handleExtensionMessage);
  }
});

/** Posts hasBwInstalled only after background confirms a known vault host. */
function handleExtensionInstallCheck(referrer: string) {
  chrome.runtime.sendMessage({ command: VaultMessages.checkBwInstalled, referrer }, (response) => {
    if (chrome.runtime.lastError) {
      return;
    }
    if (response?.result === true) {
      window.postMessage({ command: VaultMessages.HasBwInstalled });
    }
  });
}

/**
 * Handles the auth result message from the window.
 *
 * @param data - Data from the window message
 * @param referrer - The referrer of the window
 */
function handleAuthResultMessage(data: ContentMessageWindowData, referrer: string) {
  const { command, lastpass, code, state } = data;
  sendExtensionRuntimeMessage({ command, code, state, lastpass, referrer });
}

/**
 * Handles the Duo 2FA result message from the window.
 *
 * @param data - Data from the window message
 * @param referrer - The referrer of the window
 */
async function handleDuoResultMessage(data: ContentMessageWindowData, referrer: string) {
  const { command, code, state } = data;
  sendExtensionRuntimeMessage({ command, code, state, referrer });
}

/**
 * Handles the webauthn result message from the window.
 *
 * @param data - Data from the window message
 * @param referrer - The referrer of the window
 */
function handleWebAuthnResultMessage(data: ContentMessageWindowData, referrer: string) {
  const { command, remember } = data;
  sendExtensionRuntimeMessage({ command, data: data.data, remember, referrer });
}

/** @deprecated use {@link handleOpenBrowserExtensionToUrlMessage} */
function handleOpenAtRiskPasswordsMessage() {
  sendExtensionRuntimeMessage({ command: VaultMessages.OpenAtRiskPasswords });
}

function handleOpenBrowserExtensionToUrlMessage({ url }: { url?: ExtensionPageUrls }) {
  sendExtensionRuntimeMessage({ command: VaultMessages.OpenBrowserExtensionToUrl, url });
}

/**
 * Handles window message events, validating source and extracting referrer for security.
 *
 * @param event - The window message event
 */
function handleWindowMessageEvent(event: MessageEvent) {
  const { source, data, origin } = event;
  /**
   * Reject synthetic events (not originating from the user agent)
   */
  if (!EventSecurity.isEventTrusted(event) || source !== window || !data?.command) {
    return;
  }

  // Extract hostname from event.origin for secure referrer validation in background script
  let referrer: string;
  // Sandboxed iframe or opaque origin support
  if (origin === "null") {
    referrer = "null";
  } else {
    try {
      const originUrl = new URL(origin);
      referrer = originUrl.hostname;
    } catch {
      return;
    }
  }

  const handler = windowMessageHandlers[data.command];
  if (handler) {
    handler({ data, referrer });
  }
}

/**
 * Commands to forward from this script to the extension background.
 *
 * Only add a command here when a script outside the background needs to act on it. Forwarding
 * makes the command reachable by anything that can reach this content script.
 *
 * Do not add commands containing sensitive information to this set. Use the background's
 * `IntraprocessMessageSender` to transmit those commands instead of forwarding.
 */
const forwardCommands = new Set(["bgUnlockPopoutOpened", "addedCipher"]);

/**
 * Handles messages from the extension. Currently, this is
 * used to forward messages from the background context to
 * other scripts within the extension.
 *
 * @param message - The message from the extension
 */
function handleExtensionMessage(message: any) {
  if (forwardCommands.has(message.command)) {
    sendExtensionRuntimeMessage(message);
  }
}

/**
 * Sends a message to the extension runtime, and ignores
 * any potential promises that should be handled using
 * the `void` operator.
 *
 * @param message - The message to send to the extension runtime
 */
function sendExtensionRuntimeMessage(message: any) {
  void chrome.runtime.sendMessage(message);
}

/**
 * Duplicate implementation of the same named method within `apps/browser/src/autofill/utils/index.ts`.
 * This is done due to some strange observed compilation behavior present when importing the method from
 * the utils file.
 *
 * TODO: Investigate why webpack tree shaking is not removing other methods when importing from the utils file.
 * Possible cause can be seen below:
 * @see https://stackoverflow.com/questions/71679366/webpack5-does-not-seem-to-tree-shake-unused-exports
 *
 * @param callback - Callback function to run when the extension disconnects
 */
function setupExtensionDisconnectAction(callback: (port: chrome.runtime.Port) => void) {
  const port = chrome.runtime.connect({ name: "autofill-injected-script-port" });
  const onDisconnectCallback = (disconnectedPort: chrome.runtime.Port) => {
    callback(disconnectedPort);
    port.onDisconnect.removeListener(onDisconnectCallback);
  };
  port.onDisconnect.addListener(onDisconnectCallback);
}
