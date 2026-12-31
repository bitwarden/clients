(function () {
  // The page-load trigger. The browser runs it at the start of each document's load, but some
  // browsers also run it in documents that loaded before the extension was installed or updated.
  // Detecting when this occurs ensures load detection doesn't issue false positives.
  void chrome.runtime.sendMessage({
    command: "triggerAutofillScriptInjection",
    documentLoading: globalThis.document.readyState === "loading",
  });
})();
