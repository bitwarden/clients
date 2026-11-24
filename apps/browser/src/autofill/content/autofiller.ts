import { AutofillerCommand, AutofillMessageCommand } from "../enums/autofill-message.enums";
import { setupExtensionDisconnectAction } from "../utils";

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", loadAutofiller);
} else {
  loadAutofiller();
}

function loadAutofiller() {
  let pageHref: null | string = null;
  let doFillInterval: number | NodeJS.Timeout;
  const handleExtensionDisconnect = () => {
    clearDoFillInterval();
  };
  const handleExtensionMessage = (message: any) => {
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

  function doFillIfNeeded() {
    if (pageHref !== window.location.href) {
      pageHref = window.location.href;
      // Report the page transition as a fact. The background decides whether it warrants a fill.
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

  function setupExtensionEventListeners() {
    setupExtensionDisconnectAction(handleExtensionDisconnect);
    chrome.runtime.onMessage.addListener(handleExtensionMessage);
  }
}
