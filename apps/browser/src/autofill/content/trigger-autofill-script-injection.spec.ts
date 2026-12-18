describe("TriggerAutofillScriptInjection", () => {
  afterEach(() => {
    jest.resetModules();
    jest.restoreAllMocks();
    jest.clearAllMocks();
  });

  describe("init", () => {
    it.each<[DocumentReadyState, boolean]>([
      ["loading", true],
      ["interactive", false],
      ["complete", false],
    ])(
      "asks the background for injection, saying whether a %s document is still loading",
      (readyState, documentLoading) => {
        jest.spyOn(document, "readyState", "get").mockReturnValue(readyState);

        // FIXME: Remove when updating file. Eslint update
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        require("../content/trigger-autofill-script-injection");

        expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({
          command: "triggerAutofillScriptInjection",
          documentLoading,
        });
      },
    );
  });
});
