import { mock } from "jest-mock-extended";

import { createChromeTabMock } from "../../autofill/spec/autofill-mocks";

import { BrowserApi } from "./browser-api";
import BrowserPopupUtils, {
  CLOSE_TOOLBAR_POPUP_COMMAND,
  POPUP_WIDTH_STORAGE_KEY,
  PopupWidthOptions,
} from "./browser-popup-utils";

describe("BrowserPopupUtils", () => {
  afterEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
  });

  describe("inSidebar", () => {
    it("should return true if the window contains the sidebar query param", () => {
      const win = { location: { href: "https://jest-testing.com?uilocation=sidebar" } } as Window;

      expect(BrowserPopupUtils.inSidebar(win)).toBe(true);
    });

    it("should return false if the window does not contain the sidebar query param", () => {
      const win = { location: { href: "https://jest-testing.com?uilocation=popout" } } as Window;

      expect(BrowserPopupUtils.inSidebar(win)).toBe(false);
    });
  });

  describe("inSidePanel", () => {
    it("should return true if the window URL contains uilocation=sidepanel", () => {
      const win = {
        location: { href: "https://jest-testing.com?uilocation=sidepanel" },
      } as Window;

      expect(BrowserPopupUtils.inSidePanel(win)).toBe(true);
    });

    it("should return false if the window URL does not contain uilocation=sidepanel", () => {
      const win = {
        location: { href: "https://jest-testing.com?uilocation=popout" },
      } as Window;

      expect(BrowserPopupUtils.inSidePanel(win)).toBe(false);
    });
  });

  describe("inPopout", () => {
    it("should return true if the window contains the popout query param", () => {
      const win = { location: { href: "https://jest-testing.com?uilocation=popout" } } as Window;

      expect(BrowserPopupUtils.inPopout(win)).toBe(true);
    });

    it("should return false if the window does not contain the popout query param", () => {
      const win = { location: { href: "https://jest-testing.com?uilocation=sidebar" } } as Window;

      expect(BrowserPopupUtils.inPopout(win)).toBe(false);
    });
  });

  describe("inSingleActionPopout", () => {
    it("should return true if the window contains the singleActionPopout query param", () => {
      const win = {
        location: { href: "https://jest-testing.com?singleActionPopout=123" },
      } as Window;

      expect(BrowserPopupUtils.inSingleActionPopout(win, "123")).toBe(true);
    });

    it("should return false if the window does not contain the singleActionPopout query param", () => {
      const win = { location: { href: "https://jest-testing.com" } } as Window;

      expect(BrowserPopupUtils.inSingleActionPopout(win, "123")).toBe(false);
    });
  });

  describe("inPopup", () => {
    it("should return true if the window does not contain the popup query param", () => {
      const win = { location: { href: "https://jest-testing.com" } } as Window;

      expect(BrowserPopupUtils.inPopup(win)).toBe(true);
    });

    it("should return true if the window contains the popup query param", () => {
      const win = { location: { href: "https://jest-testing.com?uilocation=popup" } } as Window;

      expect(BrowserPopupUtils.inPopup(win)).toBe(true);
    });

    it("should return false if the window does not contain the popup query param", () => {
      const win = { location: { href: "https://jest-testing.com?uilocation=sidebar" } } as Window;

      expect(BrowserPopupUtils.inPopup(win)).toBe(false);
    });
  });

  describe("getContentScrollY", () => {
    it("should return the scroll position of the popup", () => {
      const win = {
        document: { getElementsByTagName: () => [{ scrollTop: 100 }] },
      } as unknown as Window;

      expect(BrowserPopupUtils.getContentScrollY(win)).toBe(100);
    });
  });

  describe("setContentScrollY", () => {
    it("should set the scroll position of the popup", async () => {
      window.document.body.innerHTML = `
        <main>
          <div></div>
        </main>
      `;

      await BrowserPopupUtils.setContentScrollY(window, 200);

      expect(window.document.getElementsByTagName("main")[0].scrollTop).toBe(200);
    });

    it("should not set the scroll position of the popup if the scrollY is null", async () => {
      window.document.body.innerHTML = `
        <main>
          <div></div>
        </main>
      `;

      await BrowserPopupUtils.setContentScrollY(window, null);

      expect(window.document.getElementsByTagName("main")[0].scrollTop).toBe(0);
    });

    it("will set the scroll position of the popup after the provided delay", async () => {
      jest.useRealTimers();
      window.document.body.innerHTML = `
        <div class="scrolling-container">
          <div></div>
        </div>
      `;

      await BrowserPopupUtils.setContentScrollY(window, 300, {
        delay: 200,
        containerSelector: ".scrolling-container",
      });

      expect(window.document.querySelector(".scrolling-container").scrollTop).toBe(300);
    });
  });

  describe("backgroundInitializationRequired", () => {
    it("return true if the background page is a null value", () => {
      jest.spyOn(BrowserApi, "getBackgroundPage").mockReturnValue(null);

      expect(BrowserPopupUtils.backgroundInitializationRequired()).toBe(true);
    });

    it("return false if the background page is not a null value", () => {
      jest.spyOn(BrowserApi, "getBackgroundPage").mockReturnValue({});

      expect(BrowserPopupUtils.backgroundInitializationRequired()).toBe(false);
    });
  });

  describe("openPopout", () => {
    beforeEach(() => {
      jest.replaceProperty(BrowserApi, "isFirefox", false);
      jest.spyOn(BrowserApi, "getWindow").mockResolvedValueOnce({
        id: 1,
        left: 100,
        top: 100,
        focused: false,
        alwaysOnTop: false,
        incognito: false,
        width: PopupWidthOptions.default,
      });
      jest.spyOn(BrowserApi, "getPlatformInfo").mockResolvedValue({
        os: "win",
      } as chrome.runtime.PlatformInfo);
      jest.spyOn(BrowserApi, "createWindow").mockImplementation();
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it.each([
      { os: "win", left: 2560, top: -200 },
      { os: "win", left: -1920, top: 100 },
      { os: "linux", left: 1920, top: 100 },
      { os: "mac", left: 100, top: 100 },
    ] as const)(
      "lets Firefox position popouts on $os at ($left, $top)",
      async ({ os, left, top }) => {
        jest.replaceProperty(BrowserApi, "isFirefox", true);
        jest
          .spyOn(BrowserApi, "getWindow")
          .mockReset()
          .mockResolvedValueOnce(mock<chrome.windows.Window>({ id: 2, left, top, width: 1920 }));
        jest
          .spyOn(BrowserApi, "getPlatformInfo")
          .mockResolvedValue(mock<chrome.runtime.PlatformInfo>({ os }));
        jest.spyOn(BrowserApi, "tabsQuery").mockResolvedValueOnce([]);

        await BrowserPopupUtils.openPopout("popup/index.html#/fido2", {
          senderWindowId: 2,
          singleActionKey: "vault_Fido2Popout_session",
          forceCloseExistingWindows: true,
          windowOptions: { height: 570 },
        });

        expect(BrowserApi.getWindow).toHaveBeenCalledWith(2);
        expect(BrowserApi.createWindow).toHaveBeenCalledWith({
          type: "popup",
          focused: true,
          width: PopupWidthOptions.default,
          height: 570,
          url: "chrome-extension://id/popup/index.html?uilocation=popout&singleActionPopout=vault_Fido2Popout_session#/fido2",
        });
      },
    );

    it("does not reposition an existing Firefox popout using sender coordinates", async () => {
      jest.replaceProperty(BrowserApi, "isFirefox", true);
      jest.spyOn(BrowserApi, "tabsQuery").mockResolvedValueOnce([
        createChromeTabMock({
          url: "chrome-extension://id/popup/index.html?singleActionPopout=123",
          windowId: 3,
        }),
      ]);
      jest.spyOn(BrowserApi, "updateWindowProperties").mockResolvedValueOnce();

      await BrowserPopupUtils.openPopout("popup/index.html", { singleActionKey: "123" });

      expect(BrowserApi.createWindow).not.toHaveBeenCalled();
      expect(BrowserApi.updateWindowProperties).toHaveBeenCalledWith(3, {
        focused: true,
        width: PopupWidthOptions.default,
        height: 630,
        left: undefined,
        top: undefined,
      });
    });

    it("honors explicit position overrides on Firefox", async () => {
      jest.replaceProperty(BrowserApi, "isFirefox", true);

      await BrowserPopupUtils.openPopout("popup/index.html", {
        windowOptions: { left: 200, top: 300 },
      });

      expect(BrowserApi.createWindow).toHaveBeenCalledWith(
        expect.objectContaining({ left: 200, top: 300 }),
      );
    });

    it("creates a window with the default window options", async () => {
      const url = "popup/index.html";
      jest.spyOn(BrowserPopupUtils as any, "isSingleActionPopoutOpen").mockResolvedValueOnce(false);

      await BrowserPopupUtils.openPopout(url);

      expect(BrowserApi.createWindow).toHaveBeenCalledWith({
        type: "popup",
        focused: true,
        width: PopupWidthOptions.default,
        height: 630,
        left: 85,
        top: 190,
        url: `chrome-extension://id/${url}?uilocation=popout`,
      });
    });

    it("skips parsing the passed extension url path if the option to do that is set", () => {
      const url = "popup/index.html?uilocation=popout#/tabs/vault";
      jest.spyOn(BrowserPopupUtils as any, "isSingleActionPopoutOpen").mockResolvedValueOnce(false);
      jest.spyOn(BrowserPopupUtils as any, "buildPopoutUrl");

      // FIXME: Verify that this floating promise is intentional. If it is, add an explanatory comment and ensure there is proper error handling.
      // eslint-disable-next-line @typescript-eslint/no-floating-promises
      BrowserPopupUtils.openPopout(url);

      expect(BrowserPopupUtils["buildPopoutUrl"]).not.toHaveBeenCalled();
    });

    it("replaces any existing `uilocation=` query params within the passed extension url path to state the uilocation is a popup", async () => {
      const url = "popup/index.html?uilocation=sidebar#/tabs/vault";
      jest.spyOn(BrowserPopupUtils as any, "isSingleActionPopoutOpen").mockResolvedValueOnce(false);

      await BrowserPopupUtils.openPopout(url);

      expect(BrowserApi.createWindow).toHaveBeenCalledWith({
        type: "popup",
        focused: true,
        width: PopupWidthOptions.default,
        height: 630,
        left: 85,
        top: 190,
        url: `chrome-extension://id/popup/index.html?uilocation=popout#/tabs/vault`,
      });
    });

    it("creates a single action popout window", async () => {
      const url = "popup/index.html";
      jest.spyOn(BrowserPopupUtils as any, "isSingleActionPopoutOpen").mockResolvedValueOnce(false);

      await BrowserPopupUtils.openPopout(url, { singleActionKey: "123" });

      expect(BrowserApi.createWindow).toHaveBeenCalledWith({
        type: "popup",
        focused: true,
        width: PopupWidthOptions.default,
        height: 630,
        left: 85,
        top: 190,
        url: `chrome-extension://id/${url}?uilocation=popout&singleActionPopout=123`,
      });
    });

    it("does not create a single action popout window if it is already open", async () => {
      const url = "popup/index.html";
      jest.spyOn(BrowserPopupUtils as any, "isSingleActionPopoutOpen").mockResolvedValueOnce(true);

      await BrowserPopupUtils.openPopout(url, { singleActionKey: "123" });

      expect(BrowserApi.createWindow).not.toHaveBeenCalled();
    });

    it("creates a window with the provided window options", async () => {
      const url = "popup/index.html";
      jest.spyOn(BrowserPopupUtils as any, "isSingleActionPopoutOpen").mockResolvedValueOnce(false);

      await BrowserPopupUtils.openPopout(url, {
        windowOptions: {
          type: "popup",
          focused: false,
          width: 100,
          height: 100,
        },
      });

      expect(BrowserApi.createWindow).toHaveBeenCalledWith({
        type: "popup",
        focused: false,
        width: 100,
        height: 100,
        left: 85,
        top: 190,
        url: `chrome-extension://id/${url}?uilocation=popout`,
      });
    });

    it("opens a single action window if the forceCloseExistingWindows param is true", async () => {
      const url = "popup/index.html";
      jest.spyOn(BrowserPopupUtils as any, "isSingleActionPopoutOpen").mockResolvedValueOnce(true);

      await BrowserPopupUtils.openPopout(url, {
        singleActionKey: "123",
        forceCloseExistingWindows: true,
      });

      expect(BrowserApi.createWindow).toHaveBeenCalledWith({
        type: "popup",
        focused: true,
        width: PopupWidthOptions.default,
        height: 630,
        left: 85,
        top: 190,
        url: `chrome-extension://id/${url}?uilocation=popout&singleActionPopout=123`,
      });
    });

    it("uses the narrow width when localStorage has the narrow setting", async () => {
      const url = "popup/index.html";
      jest.spyOn(BrowserPopupUtils as any, "isSingleActionPopoutOpen").mockResolvedValueOnce(false);
      localStorage.setItem(POPUP_WIDTH_STORAGE_KEY, "narrow");

      await BrowserPopupUtils.openPopout(url);

      expect(BrowserApi.createWindow).toHaveBeenCalledWith(
        expect.objectContaining({
          width: PopupWidthOptions.narrow,
        }),
      );
    });

    it("uses the wide width when localStorage has the wide setting", async () => {
      const url = "popup/index.html";
      jest.spyOn(BrowserPopupUtils as any, "isSingleActionPopoutOpen").mockResolvedValueOnce(false);
      localStorage.setItem(POPUP_WIDTH_STORAGE_KEY, "wide");

      await BrowserPopupUtils.openPopout(url);

      expect(BrowserApi.createWindow).toHaveBeenCalledWith(
        expect.objectContaining({
          width: PopupWidthOptions.wide,
        }),
      );
    });

    it("falls back to chrome.storage width when localStorage has no stored width", async () => {
      const url = "popup/index.html";
      jest.spyOn(BrowserPopupUtils as any, "isSingleActionPopoutOpen").mockResolvedValueOnce(false);
      (chrome.storage.local.get as jest.Mock).mockResolvedValueOnce({
        "global_popupStyle_popup-width": { __json__: true, value: '"narrow"' },
      });

      await BrowserPopupUtils.openPopout(url);

      expect(BrowserApi.createWindow).toHaveBeenCalledWith(
        expect.objectContaining({
          width: PopupWidthOptions.narrow,
        }),
      );
    });

    it("omits position when on Linux with Wayland-like coordinates (left=0, top=0)", async () => {
      const url = "popup/index.html";
      jest.spyOn(BrowserApi, "getWindow").mockReset().mockResolvedValueOnce({
        id: 2,
        left: 0,
        top: 0,
        focused: false,
        alwaysOnTop: false,
        incognito: false,
        width: PopupWidthOptions.default,
      });
      jest.spyOn(BrowserApi, "getPlatformInfo").mockResolvedValue({
        os: "linux",
      } as chrome.runtime.PlatformInfo);
      jest.spyOn(BrowserPopupUtils as any, "isSingleActionPopoutOpen").mockResolvedValueOnce(false);

      await BrowserPopupUtils.openPopout(url);

      expect(BrowserApi.createWindow).toHaveBeenCalledWith({
        type: "popup",
        focused: true,
        width: PopupWidthOptions.default,
        height: 630,
        url: `chrome-extension://id/${url}?uilocation=popout`,
      });
    });

    it("includes position when on Linux with non-zero window coordinates", async () => {
      const url = "popup/index.html";
      // Uses the beforeEach window (left: 100, top: 100) — non-zero, so not Wayland-like.
      jest.spyOn(BrowserApi, "getPlatformInfo").mockResolvedValue({
        os: "linux",
      } as chrome.runtime.PlatformInfo);
      jest.spyOn(BrowserPopupUtils as any, "isSingleActionPopoutOpen").mockResolvedValueOnce(false);

      await BrowserPopupUtils.openPopout(url);

      expect(BrowserApi.createWindow).toHaveBeenCalledWith({
        type: "popup",
        focused: true,
        width: PopupWidthOptions.default,
        height: 630,
        left: 85,
        top: 190,
        url: `chrome-extension://id/${url}?uilocation=popout`,
      });
    });
  });

  describe("openCurrentPagePopout", () => {
    it("opens a popout window for the current page", async () => {
      const win = { location: { href: "https://example.com#/tabs/current" } } as Window;
      jest.spyOn(BrowserPopupUtils, "openPopout").mockImplementation();
      jest.spyOn(BrowserApi, "closePopup").mockImplementation();
      jest.spyOn(BrowserPopupUtils, "inPopup").mockReturnValue(false);

      await BrowserPopupUtils.openCurrentPagePopout(win);

      expect(BrowserPopupUtils.openPopout).toHaveBeenCalledWith("/#/tabs/vault");
      expect(BrowserApi.closePopup).not.toHaveBeenCalled();
    });

    it("opens a popout window for the specified URL", async () => {
      const win = {} as Window;
      jest.spyOn(BrowserPopupUtils, "openPopout").mockImplementation();
      jest.spyOn(BrowserPopupUtils, "inPopup").mockReturnValue(false);

      await BrowserPopupUtils.openCurrentPagePopout(win, "https://example.com#/settings");

      expect(BrowserPopupUtils.openPopout).toHaveBeenCalledWith("/#/settings");
    });

    it("opens a popout window for the current page and closes the popup window", async () => {
      const win = { location: { href: "https://example.com/#/tabs/vault" } } as Window;
      jest.spyOn(BrowserPopupUtils, "openPopout").mockImplementation();
      jest.spyOn(BrowserApi, "closePopup").mockImplementation();
      jest.spyOn(BrowserPopupUtils, "inPopup").mockReturnValue(true);

      await BrowserPopupUtils.openCurrentPagePopout(win);

      expect(BrowserPopupUtils.openPopout).toHaveBeenCalledWith("/#/tabs/vault");
      expect(BrowserApi.closePopup).toHaveBeenCalledWith(win);
    });
  });

  describe("closeSingleActionPopout", () => {
    it("closes any existing single action popouts", async () => {
      const url = "popup/index.html";
      jest.useFakeTimers();
      jest.spyOn(BrowserApi, "tabsQuery").mockResolvedValueOnce([
        createChromeTabMock({
          id: 10,
          url: `chrome-extension://id/${url}?uilocation=popout&singleActionPopout=123`,
          windowId: 11,
        }),
        createChromeTabMock({
          id: 20,
          url: `chrome-extension://id/${url}?uilocation=popout&singleActionPopout=123`,
          windowId: 21,
        }),
        createChromeTabMock({
          id: 30,
          url: `chrome-extension://id/${url}?uilocation=popout&singleActionPopout=456`,
          windowId: 31,
        }),
      ]);
      jest.spyOn(BrowserApi, "removeWindow").mockResolvedValueOnce();

      await BrowserPopupUtils.closeSingleActionPopout("123");
      jest.runOnlyPendingTimers();

      expect(BrowserApi.removeWindow).toHaveBeenNthCalledWith(1, 11);
      expect(BrowserApi.removeWindow).toHaveBeenNthCalledWith(2, 21);
      expect(BrowserApi.removeWindow).not.toHaveBeenCalledWith(31);
    });
  });

  describe("closeCurrentPopupOrPopout", () => {
    const win = {} as Window;

    beforeEach(() => {
      jest.spyOn(BrowserApi, "getExtensionViews").mockReturnValue([]);
    });

    it("closes the browser action popup when the view is a popup", async () => {
      jest.spyOn(BrowserPopupUtils, "inPopup").mockReturnValue(true);
      jest.spyOn(BrowserPopupUtils, "inPopout").mockReturnValue(false);
      jest.spyOn(BrowserApi, "closePopup").mockImplementation();
      jest.spyOn(BrowserApi, "getWindow");
      jest.spyOn(BrowserApi, "removeWindow");

      await BrowserPopupUtils.closeCurrentPopupOrPopout(win);

      expect(BrowserApi.closePopup).toHaveBeenCalledWith(win);
      expect(BrowserApi.getWindow).not.toHaveBeenCalled();
      expect(BrowserApi.removeWindow).not.toHaveBeenCalled();
    });

    it("removes the current window when the view is a popout", async () => {
      jest.spyOn(BrowserPopupUtils, "inPopup").mockReturnValue(false);
      jest.spyOn(BrowserPopupUtils, "inPopout").mockReturnValue(true);
      jest.spyOn(BrowserApi, "closePopup").mockImplementation();
      jest.spyOn(BrowserApi, "getWindow").mockResolvedValue({ id: 42 } as chrome.windows.Window);
      jest.spyOn(BrowserApi, "removeWindow").mockResolvedValue();

      await BrowserPopupUtils.closeCurrentPopupOrPopout(win);

      expect(BrowserApi.removeWindow).toHaveBeenCalledWith(42);
      expect(BrowserApi.closePopup).not.toHaveBeenCalled();
    });

    it("closes only the popup when a popout page is shown in the toolbar popup", async () => {
      jest.spyOn(BrowserPopupUtils, "inPopup").mockReturnValue(false);
      jest.spyOn(BrowserPopupUtils, "inPopout").mockReturnValue(true);
      jest.spyOn(BrowserPopupUtils, "inToolbarPopup").mockReturnValueOnce(true);
      jest.spyOn(BrowserApi, "closePopup").mockImplementation();
      jest.spyOn(BrowserApi, "removeWindow").mockResolvedValue();

      await BrowserPopupUtils.closeCurrentPopupOrPopout(win);

      expect(BrowserApi.closePopup).toHaveBeenCalledWith(win);
      expect(BrowserApi.removeWindow).not.toHaveBeenCalled();
    });

    it("does nothing when the view is neither a popup nor a popout", async () => {
      jest.spyOn(BrowserPopupUtils, "inPopup").mockReturnValue(false);
      jest.spyOn(BrowserPopupUtils, "inPopout").mockReturnValue(false);
      jest.spyOn(BrowserApi, "closePopup").mockImplementation();
      jest.spyOn(BrowserApi, "getWindow");
      jest.spyOn(BrowserApi, "removeWindow");

      await BrowserPopupUtils.closeCurrentPopupOrPopout(win);

      expect(BrowserApi.closePopup).not.toHaveBeenCalled();
      expect(BrowserApi.getWindow).not.toHaveBeenCalled();
      expect(BrowserApi.removeWindow).not.toHaveBeenCalled();
    });
  });

  describe("toolbar popup in place of a popout", () => {
    const singleActionKey = "vault_Fido2Popout_session";
    const path = "popup/index.html#/fido2?sessionId=session";
    const options = { senderWindowId: 2, singleActionKey };
    const setPopup = jest.fn();
    const openPopup = jest.fn();
    let isPopupOpenWithUrl: jest.SpyInstance;

    beforeEach(() => {
      jest.useFakeTimers();
      setPopup.mockReset().mockResolvedValue(undefined);
      openPopup.mockReset().mockResolvedValue(undefined);
      jest.replaceProperty(BrowserApi, "isFirefox", false);
      jest.replaceProperty(BrowserApi, "isSafariApi", false);
      jest
        .spyOn(BrowserApi, "getBrowserAction")
        .mockReturnValue({ setPopup, openPopup } as unknown as typeof chrome.action);
      jest
        .spyOn(BrowserApi, "getPlatformInfo")
        .mockResolvedValue(mock<chrome.runtime.PlatformInfo>({ os: "mac" }));
      jest
        .spyOn(BrowserApi, "getWindow")
        .mockResolvedValue(mock<chrome.windows.Window>({ id: 2, state: "fullscreen" }));
      isPopupOpenWithUrl = jest.spyOn(BrowserApi, "isPopupOpenWithUrl").mockResolvedValue(true);
    });

    afterEach(() => {
      jest.useRealTimers();
      jest.restoreAllMocks();
    });

    describe("openToolbarPopup", () => {
      it("opens the page in the sender window, then restores the default page", async () => {
        const opened = await BrowserPopupUtils.openToolbarPopup(path, options);

        expect(opened).toBe(true);
        expect(setPopup).toHaveBeenCalledTimes(2);
        const url = new URL(setPopup.mock.calls[0][0].popup);
        expect(url.searchParams.get("uilocation")).toBe("popout");
        expect(url.searchParams.get("singleActionPopout")).toBe(singleActionKey);
        expect(url.hash).toBe("#/fido2?sessionId=session");
        expect(openPopup).toHaveBeenCalledWith({ windowId: 2 });
        expect(setPopup).toHaveBeenLastCalledWith({ popup: "popup/index.html#/" });
        expect(isPopupOpenWithUrl).toHaveBeenCalledWith(`singleActionPopout=${singleActionKey}`);
      });

      it("notices a failure in Firefox MV2, where only the browser namespace returns promises", async () => {
        jest.replaceProperty(BrowserApi, "isFirefox", true);
        jest.spyOn(BrowserApi, "isManifestVersion").mockReturnValue(false);
        jest.spyOn(console, "warn").mockImplementation();
        const rejecting = jest.fn().mockRejectedValue(new Error("requires a user gesture"));
        const original = (globalThis as any).browser;
        (globalThis as any).browser = { browserAction: { setPopup, openPopup: rejecting } };

        try {
          expect(await BrowserPopupUtils.openToolbarPopup(path, options)).toBe(false);
          expect(rejecting).toHaveBeenCalledWith({ windowId: 2 });
          expect(isPopupOpenWithUrl).not.toHaveBeenCalled();
        } finally {
          (globalThis as any).browser = original;
        }
      });

      it("leaves the popup alone on Safari", async () => {
        jest.replaceProperty(BrowserApi, "isSafariApi", true);

        expect(await BrowserPopupUtils.openToolbarPopup(path, options)).toBe(false);
        expect(setPopup).not.toHaveBeenCalled();
      });

      it("leaves the popup alone when the browser cannot open it", async () => {
        jest
          .spyOn(BrowserApi, "getBrowserAction")
          .mockReturnValue({ setPopup } as unknown as typeof chrome.action);

        expect(await BrowserPopupUtils.openToolbarPopup(path, options)).toBe(false);
        expect(setPopup).not.toHaveBeenCalled();
      });

      it("logs the error, reports failure and restores the default page when opening throws", async () => {
        const error = new Error("Failed to open popup.");
        const consoleWarn = jest.spyOn(console, "warn").mockImplementation();
        openPopup.mockRejectedValue(error);

        expect(await BrowserPopupUtils.openToolbarPopup(path, options)).toBe(false);
        expect(setPopup).toHaveBeenLastCalledWith({ popup: "popup/index.html#/" });
        expect(consoleWarn).toHaveBeenCalledWith(expect.any(String), error);
      });

      it("reports failure when the popup never appears", async () => {
        isPopupOpenWithUrl.mockResolvedValue(false);

        const opened = BrowserPopupUtils.openToolbarPopup(path, options);
        await jest.advanceTimersByTimeAsync(5000);

        expect(await opened).toBe(false);
      });
    });

    describe("openToolbarPopupIfFullscreen", () => {
      it("opens the popup when the sender window is fullscreen on macOS", async () => {
        expect(await BrowserPopupUtils.openToolbarPopupIfFullscreen(path, options)).toBe(true);
        expect(openPopup).toHaveBeenCalledWith({ windowId: 2 });
      });

      it.each(["normal", "maximized"] as const)(
        "leaves the popup alone when the sender window is %s",
        async (state) => {
          jest
            .spyOn(BrowserApi, "getWindow")
            .mockResolvedValue(mock<chrome.windows.Window>({ id: 2, state }));

          expect(await BrowserPopupUtils.openToolbarPopupIfFullscreen(path, options)).toBe(false);
          expect(setPopup).not.toHaveBeenCalled();
        },
      );

      it.each(["win", "linux"] as const)("leaves the popup alone on %s", async (os) => {
        jest
          .spyOn(BrowserApi, "getPlatformInfo")
          .mockResolvedValue(mock<chrome.runtime.PlatformInfo>({ os }));

        expect(await BrowserPopupUtils.openToolbarPopupIfFullscreen(path, options)).toBe(false);
        expect(setPopup).not.toHaveBeenCalled();
      });

      it("leaves the popup alone on Firefox", async () => {
        jest.replaceProperty(BrowserApi, "isFirefox", true);

        expect(await BrowserPopupUtils.openToolbarPopupIfFullscreen(path, options)).toBe(false);
        expect(setPopup).not.toHaveBeenCalled();
      });
    });

    describe("singleActionToolbarPopupClosed$", () => {
      it("emits once, when the popup is no longer open", async () => {
        const closed = jest.fn();
        BrowserPopupUtils.singleActionToolbarPopupClosed$(singleActionKey).subscribe(closed);

        await jest.advanceTimersByTimeAsync(1000);
        expect(closed).not.toHaveBeenCalled();

        isPopupOpenWithUrl.mockResolvedValue(false);
        await jest.advanceTimersByTimeAsync(1000);
        expect(closed).toHaveBeenCalledTimes(1);
      });
    });

    describe("closeSingleActionToolbarPopup", () => {
      it("sends nothing when the popup is not open", async () => {
        isPopupOpenWithUrl.mockResolvedValue(false);
        const sendMessage = jest.spyOn(BrowserApi, "sendMessage").mockResolvedValue(undefined);

        await BrowserPopupUtils.closeSingleActionToolbarPopup(singleActionKey);

        expect(sendMessage).not.toHaveBeenCalled();
      });

      it("repeats the request until the popup has closed", async () => {
        isPopupOpenWithUrl
          .mockResolvedValueOnce(true)
          .mockResolvedValueOnce(true)
          .mockResolvedValue(false);
        const sendMessage = jest
          .spyOn(BrowserApi, "sendMessage")
          .mockRejectedValueOnce(new Error("Could not establish connection."))
          .mockResolvedValue(undefined);

        const closing = BrowserPopupUtils.closeSingleActionToolbarPopup(singleActionKey);
        await jest.advanceTimersByTimeAsync(5000);
        await closing;

        expect(sendMessage).toHaveBeenCalledTimes(2);
        expect(sendMessage).toHaveBeenCalledWith(CLOSE_TOOLBAR_POPUP_COMMAND, { singleActionKey });
      });
    });

    describe("closeIfSingleActionToolbarPopup", () => {
      const win = {
        location: { href: `https://jest-testing.com?singleActionPopout=${singleActionKey}` },
      } as Window;

      it.each([
        { views: [win], key: singleActionKey, closes: true },
        { views: [win], key: "vault_Fido2Popout_other", closes: false },
        { views: [], key: singleActionKey, closes: false },
      ])("closes=$closes for key $key", ({ views, key, closes }) => {
        jest.spyOn(BrowserApi, "getExtensionViews").mockReturnValue(views);
        const closePopup = jest.spyOn(BrowserApi, "closePopup").mockImplementation();

        BrowserPopupUtils.closeIfSingleActionToolbarPopup(win, key);

        expect(closePopup).toHaveBeenCalledTimes(closes ? 1 : 0);
      });
    });
  });

  describe("waitForAllPopupsClose", () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it("should resolve immediately if no popups are open", async () => {
      jest.spyOn(BrowserApi, "isAnyPopupOrPopoutOpen").mockResolvedValue(false);

      const promise = BrowserPopupUtils.waitForAllPopupsClose();
      jest.advanceTimersByTime(100);

      await expect(promise).resolves.toBeUndefined();
      expect(BrowserApi.isAnyPopupOrPopoutOpen).toHaveBeenCalledTimes(1);
    });

    it("should resolve after timeout if popup never closes when using custom timeout", async () => {
      jest.spyOn(BrowserApi, "isAnyPopupOrPopoutOpen").mockResolvedValue(true);

      const promise = BrowserPopupUtils.waitForAllPopupsClose(500);

      // Advance past the timeout
      jest.advanceTimersByTime(600);

      await expect(promise).resolves.toBeUndefined();
    });

    it("should resolve after timeout if popup never closes when using default timeout", async () => {
      jest.spyOn(BrowserApi, "isAnyPopupOrPopoutOpen").mockResolvedValue(true);

      const promise = BrowserPopupUtils.waitForAllPopupsClose();

      // Advance past the default timeout
      jest.advanceTimersByTime(1100);

      await expect(promise).resolves.toBeUndefined();
    });

    it("should stop polling after popup closes before timeout", async () => {
      let callCount = 0;
      jest.spyOn(BrowserApi, "isAnyPopupOrPopoutOpen").mockImplementation(async () => {
        callCount++;
        return callCount <= 2;
      });

      const promise = BrowserPopupUtils.waitForAllPopupsClose(1000);

      // Advance to when popup closes (300ms)
      jest.advanceTimersByTime(300);

      await expect(promise).resolves.toBeUndefined();

      // Advance further to ensure no more calls are made
      jest.advanceTimersByTime(1000);

      expect(BrowserApi.isAnyPopupOrPopoutOpen).toHaveBeenCalledTimes(3);
    });
  });

  describe("isSingleActionPopoutOpen", () => {
    const windowOptions = {
      id: 1,
      left: 100,
      top: 100,
      focused: false,
      alwaysOnTop: false,
      incognito: false,
      width: 500,
      height: 800,
    };

    beforeEach(() => {
      jest.spyOn(BrowserApi, "updateWindowProperties").mockImplementation();
      jest.spyOn(BrowserApi, "removeWindow").mockImplementation();
    });

    it("returns false if the popoutKey is not provided", async () => {
      await expect(BrowserPopupUtils["isSingleActionPopoutOpen"](undefined, {})).resolves.toBe(
        false,
      );
    });

    it("returns false if no popout windows are found", async () => {
      jest.spyOn(BrowserApi, "tabsQuery").mockResolvedValueOnce([]);

      await expect(
        BrowserPopupUtils["isSingleActionPopoutOpen"]("123", windowOptions),
      ).resolves.toBe(false);
    });

    it("returns false if no single action popout is found relating to the popoutKey", async () => {
      jest.spyOn(BrowserApi, "tabsQuery").mockResolvedValueOnce([
        createChromeTabMock({
          id: 10,
          url: `chrome-extension://id/popup/index.html?uilocation=popout&singleActionPopout=123`,
        }),
        createChromeTabMock({
          id: 20,
          url: `chrome-extension://id/popup/index.html?uilocation=popout&singleActionPopout=123`,
        }),
        createChromeTabMock({
          id: 30,
          url: `chrome-extension://id/popup/index.html?uilocation=popout&singleActionPopout=456`,
        }),
      ]);

      await expect(
        BrowserPopupUtils["isSingleActionPopoutOpen"]("789", windowOptions),
      ).resolves.toBe(false);
    });

    it("returns true if a single action popout is found relating to the popoutKey", async () => {
      jest.spyOn(BrowserApi, "tabsQuery").mockResolvedValueOnce([
        createChromeTabMock({
          id: 10,
          url: `chrome-extension://id/popup/index.html?uilocation=popout&singleActionPopout=123`,
        }),
        createChromeTabMock({
          id: 20,
          url: `chrome-extension://id/popup/index.html?uilocation=popout&singleActionPopout=123`,
        }),
        createChromeTabMock({
          id: 30,
          url: `chrome-extension://id/popup/index.html?uilocation=popout&singleActionPopout=456`,
        }),
      ]);

      await expect(
        BrowserPopupUtils["isSingleActionPopoutOpen"]("123", windowOptions),
      ).resolves.toBe(true);
      expect(BrowserApi.updateWindowProperties).toHaveBeenCalledWith(2, {
        focused: true,
        width: 500,
        height: 800,
        top: 100,
        left: 100,
      });
      expect(BrowserApi.removeWindow).toHaveBeenCalledTimes(1);
    });
  });
});
