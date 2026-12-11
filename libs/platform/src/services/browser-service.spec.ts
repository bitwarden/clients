import { isBrowserSafariApi } from "./browser-service";

describe("browser-service", () => {
  describe("isBrowserSafariApi", () => {
    it("returns true if browser is safari", () => {
      jest
        .spyOn(navigator, "userAgent", "get")
        .mockReturnValue(
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Safari/605.1.15",
        );

      const result = isBrowserSafariApi();

      expect(result).toBe(true);
    });

    it("returns false if browser is chrome", () => {
      jest
        .spyOn(navigator, "userAgent", "get")
        .mockReturnValue(
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
        );

      const result = isBrowserSafariApi();

      expect(result).toBe(false);
    });

    it("returns false if browser is firefox", () => {
      jest
        .spyOn(navigator, "userAgent", "get")
        .mockReturnValue(
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:130.0) Gecko/20100101 Firefox/130.0",
        );

      const result = isBrowserSafariApi();

      expect(result).toBe(false);
    });

    describe("inside an extension", () => {
      const safariUserAgent =
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
      const headlessChromeUserAgent =
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/149.0.0.0 Safari/537.36";

      // Stands in for the extension runtime: inside an extension, `chrome.runtime.getURL("")`
      // returns the extension's base URL.
      const setExtensionUrl = (url: string) => {
        (globalThis as any).chrome = { runtime: { getURL: jest.fn(() => url) } };
      };

      afterEach(() => {
        delete (globalThis as any).chrome;
      });

      it("returns true for a safari-web-extension runtime", () => {
        setExtensionUrl("safari-web-extension://id/");
        jest.spyOn(navigator, "userAgent", "get").mockReturnValue(safariUserAgent);

        expect(isBrowserSafariApi()).toBe(true);
      });

      it.each([
        ["a Safari user agent override", safariUserAgent],
        ["headless Chrome", headlessChromeUserAgent],
      ])("returns false for a chrome-extension runtime with %s", (_, userAgent) => {
        setExtensionUrl("chrome-extension://id/");
        jest.spyOn(navigator, "userAgent", "get").mockReturnValue(userAgent);

        expect(isBrowserSafariApi()).toBe(false);
      });
    });
  });
});
