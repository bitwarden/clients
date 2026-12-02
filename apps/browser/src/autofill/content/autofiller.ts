import { AutofillerCommand, AutofillMessageCommand } from "../enums/autofill-message.enums";
import { setupExtensionDisconnectAction } from "../utils";
import { EventSecurity } from "../utils/event-security";

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", loadAutofiller);
} else {
  loadAutofiller();
}

function loadAutofiller() {
  let pageHref: null | string = null;
  let filledThisHref = false;
  let delayFillTimeout: number;
  let doFillInterval: number | NodeJS.Timeout;
  const handleExtensionDisconnect = () => {
    clearDoFillInterval();
    clearDelayFillTimeout();
  };
  const handleExtensionMessage = (message: any) => {
    if (message.command === "fillForm" && pageHref === message.url) {
      filledThisHref = true;
      return;
    }
    if (message.command === AutofillerCommand.disable) {
      handleExtensionDisconnect();
    }
  };

  setupExtensionEventListeners();
  triggerUserFillOnLoad();

  function triggerUserFillOnLoad() {
    clearDoFillInterval();
    doFillInterval = setInterval(() => doFillIfNeeded(), 500);
  }

  function doFillIfNeeded(force = false) {
    if (force || pageHref !== window.location.href) {
      if (!force) {
        // Some websites are slow and rendering all page content. Try to fill again later
        // if we haven't already.
        filledThisHref = false;
        clearDelayFillTimeout();
        delayFillTimeout = window.setTimeout(() => {
          if (!filledThisHref) {
            doFillIfNeeded(true);
          }
        }, 1500);
      }

      pageHref = window.location.href;
      // Report the page transition as a fact. The background buffers it
      // against monitoring state and decides whether it warrants a fill.
      const msg: any = {
        command: AutofillMessageCommand.pageTransitionDetected,
        sender: "autofiller",
      };

      void chrome.runtime.sendMessage(msg);
    }
  }

  function clearDoFillInterval() {
    if (doFillInterval) {
      window.clearInterval(doFillInterval);
    }
  }

  function clearDelayFillTimeout() {
    if (delayFillTimeout) {
      window.clearTimeout(delayFillTimeout);
    }
  }

  function setupExtensionEventListeners() {
    setupExtensionDisconnectAction(handleExtensionDisconnect);
    chrome.runtime.onMessage.addListener(handleExtensionMessage);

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
  }
}
