// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import {
  concatMap,
  filter,
  firstValueFrom,
  interval,
  map,
  Observable,
  of,
  switchMap,
  take,
  takeWhile,
  timeout,
} from "rxjs";

import { ExtensionPageUrls } from "@bitwarden/common/vault/enums";

import { ScrollOptions } from "./abstractions/browser-popup-utils.abstractions";
import { BrowserApi } from "./browser-api";
import {
  POPUP_WIDTH_STORAGE_KEY,
  PopupWidthOption,
  PopupWidthOptions,
  isPopupLocation,
  parsePopupWidthOption,
} from "./popup-view";

export { POPUP_WIDTH_STORAGE_KEY, PopupWidthOptions };
export type { PopupWidthOption };

/** Message asking the toolbar popup opened with the passed `singleActionKey` to close itself. */
export const CLOSE_TOOLBAR_POPUP_COMMAND = "closeSingleActionToolbarPopup";

const TOOLBAR_POPUP_POLL_INTERVAL_MS = 200;
const TOOLBAR_POPUP_OPEN_ATTEMPTS = 10;
const TOOLBAR_POPUP_CLOSE_ATTEMPTS = 25;

export default class BrowserPopupUtils {
  /**
   * Identifies if the popup is within the sidebar.
   *
   * @param win - The passed window object.
   */
  static inSidebar(win: Window): boolean {
    return BrowserPopupUtils.urlContainsSearchParams(win, "uilocation", "sidebar");
  }

  /**
   * Identifies if the popup is within the popout.
   *
   * @param win - The passed window object.
   */
  static inPopout(win: Window): boolean {
    return BrowserPopupUtils.urlContainsSearchParams(win, "uilocation", "popout");
  }

  /**
   * Identifies if the page is displayed in the toolbar popup, whatever its `uilocation` says.
   * See {@link openToolbarPopup} for when the two differ.
   *
   * @param win - The passed window object.
   */
  static inToolbarPopup(win: Window): boolean {
    return BrowserApi.getExtensionViews({ type: "popup" }).includes(win);
  }

  /**
   * Identifies if the popup is within the Chrome Side Panel.
   *
   * @param win - The passed window object.
   */
  static inSidePanel(win: Window): boolean {
    return BrowserPopupUtils.urlContainsSearchParams(win, "uilocation", "sidepanel");
  }

  /**
   * Check if the current popup view is open inside of the current browser tab
   * (it is possible in Chrome to open the extension in a tab)
   */
  static async isInTab() {
    const tabId = (await BrowserApi.getCurrentTab())?.id;

    if (tabId === undefined || tabId === null) {
      return false;
    }

    const result = BrowserApi.getExtensionViews({ tabId, type: "tab" });

    return result.length > 0;
  }

  /**
   * Identifies if the popup is within the single action popout.
   *
   * @param win - The passed window object.
   * @param popoutKey - The single action popout key used to identify the popout.
   */
  static inSingleActionPopout(win: Window, popoutKey: string): boolean {
    return BrowserPopupUtils.urlContainsSearchParams(win, "singleActionPopout", popoutKey);
  }

  /**
   * Identifies if the popup is within the popup.
   *
   * @param win - The passed window object.
   */
  static inPopup(win: Window): boolean {
    return isPopupLocation(win.location.href);
  }

  /**
   * Gets the scroll position of the popup.
   *
   * @param win - The passed window object.
   * @param scrollingContainer - Element tag name of the scrolling container.
   */
  static getContentScrollY(win: Window, scrollingContainer = "main"): number {
    const content = win.document.getElementsByTagName(scrollingContainer)[0];
    return content.scrollTop;
  }

  /**
   * Sets the scroll position of the popup.
   *
   * @param win - The passed window object.
   * @param scrollYAmount - The amount to scroll the popup.
   * @param options - Allows for setting the delay in ms to wait before scrolling the popup and the scrolling container tag name.
   */
  static async setContentScrollY(
    win: Window,
    scrollYAmount: number | undefined,
    options: ScrollOptions = {
      delay: 0,
      containerSelector: "main",
    },
  ) {
    const { delay, containerSelector } = options;
    return new Promise<void>((resolve) =>
      win.setTimeout(() => {
        const container = win.document.querySelector(containerSelector);
        if (!isNaN(scrollYAmount) && container) {
          container.scrollTop = scrollYAmount;
        }

        resolve();
      }, delay),
    );
  }

  /**
   * Identifies if the background page needs to be initialized.
   */
  static backgroundInitializationRequired() {
    return !BrowserApi.getBackgroundPage() || BrowserApi.isManifestVersion(3);
  }

  /**
   * Opens a popout window of any extension page. If the popout window is already open, it will be focused.
   * Firefox uses native window placement unless coordinates are supplied in `windowOptions`.
   *
   * @param extensionUrlPath - A relative path to the extension page. Example: "popup/index.html#/tabs/vault"
   * @param options - Options for the popout window that overrides the default options.
   */
  static async openPopout(
    extensionUrlPath: string,
    options: {
      senderWindowId?: number;
      singleActionKey?: string;
      forceCloseExistingWindows?: boolean;
      windowOptions?: Partial<chrome.windows.CreateData>;
    } = {},
  ) {
    const { senderWindowId, singleActionKey, forceCloseExistingWindows, windowOptions } = options;
    const defaultPopoutWindowOptions: chrome.windows.CreateData = {
      type: "popup",
      focused: true,
      width: await BrowserPopupUtils.getPopupWidth(),
      height: 630,
    };
    const offsetRight = 15;
    const offsetTop = 90;
    const popupWidth = defaultPopoutWindowOptions.width;
    const senderWindow = await BrowserApi.getWindow(senderWindowId);

    // On Wayland, browser window coordinates are not being precisely reported. This is
    // particularly troublesome for multi-monitor configurations, where the popup can be placed
    // far enough outside the visible area that the browser refuses to create the window and emits
    // an error: Invalid value for bounds. Bounds must be at least 50% within visible screen space.
    // It is acceptable that this heuristic may fire for X11 sessions.
    const operatingSystemIsLinux = (await BrowserApi.getPlatformInfo()).os === "linux";
    const coordsMaybeNotPrecise = senderWindow.left === 0 && senderWindow.top === 0;
    // Firefox can place popouts off-screen on displays with different scaling when given
    // explicit coordinates. Omit both coordinates to use native window placement.
    // See https://github.com/bitwarden/clients/issues/10049.
    const canPositionWindow =
      !BrowserApi.isFirefox && !(operatingSystemIsLinux && coordsMaybeNotPrecise);
    const positionOptions = canPositionWindow
      ? {
          left: senderWindow.left + senderWindow.width - popupWidth - offsetRight,
          top: senderWindow.top + offsetTop,
        }
      : {};

    const popoutWindowOptions = {
      ...defaultPopoutWindowOptions,
      ...positionOptions,
      ...windowOptions,
      url: BrowserPopupUtils.buildPopoutUrl(extensionUrlPath, singleActionKey),
    };

    if (
      (await BrowserPopupUtils.isSingleActionPopoutOpen(
        singleActionKey,
        popoutWindowOptions,
        forceCloseExistingWindows,
      )) &&
      !forceCloseExistingWindows
    ) {
      return;
    }

    return await BrowserApi.createWindow(popoutWindowOptions);
  }

  /**
   * Opens the toolbar popup on a page that would otherwise open in a popout window.
   *
   * The page keeps the popout URL, so that it behaves as it does in a popout. Code that acts on the
   * window itself must check {@link inToolbarPopup}, as that window is the user's browser window.
   *
   * @param extensionUrlPath - A relative path to the extension page. Example: "popup/index.html#/tabs/vault"
   * @param options - The key that identifies the popup, and the window to open it in.
   * @returns Whether the popup opened. When it did not, the caller should open a popout instead.
   */
  static async openToolbarPopup(
    extensionUrlPath: string,
    options: { senderWindowId: number; singleActionKey: string },
  ): Promise<boolean> {
    const { senderWindowId, singleActionKey } = options;

    if (BrowserApi.isSafariApi) {
      return false;
    }

    // In Firefox's MV2 extensions only the `browser` namespace returns promises, and so tells when
    // the popup could not be opened.
    const browserAction = (
      BrowserApi.isFirefox && !BrowserApi.isManifestVersion(3)
        ? browser.browserAction
        : BrowserApi.getBrowserAction()
    ) as typeof chrome.action;
    if (typeof browserAction?.openPopup !== "function") {
      return false;
    }

    try {
      await browserAction.setPopup({
        popup: BrowserPopupUtils.buildPopoutUrl(extensionUrlPath, singleActionKey),
      });
      await browserAction.openPopup({ windowId: senderWindowId });
    } catch (error) {
      // eslint-disable-next-line no-console
      console.warn("Failed to open the toolbar popup, using a popout window instead", error);
      return false;
    } finally {
      // Any subsequent opening of the popup should show the default page.
      await browserAction.setPopup({ popup: ExtensionPageUrls.Index });
    }

    // The browser can report success without showing the popup, so confirm that it exists.
    for (let attempt = 0; attempt < TOOLBAR_POPUP_OPEN_ATTEMPTS; attempt++) {
      if (await BrowserPopupUtils.isSingleActionToolbarPopupOpen(singleActionKey)) {
        return true;
      }
      await new Promise((resolve) => setTimeout(resolve, TOOLBAR_POPUP_POLL_INTERVAL_MS));
    }

    return false;
  }

  /**
   * Opens the toolbar popup on a page when a popout can't be shown next to the user's page. On
   * macOS, a window created while the browser is fullscreen gets its own fullscreen space, which
   * hides the page that needs the user's attention. See {@link openToolbarPopup}.
   */
  static async openToolbarPopupIfFullscreen(
    extensionUrlPath: string,
    options: { senderWindowId: number; singleActionKey: string },
  ): Promise<boolean> {
    if (BrowserApi.isFirefox || (await BrowserApi.getPlatformInfo()).os !== "mac") {
      return false;
    }

    if ((await BrowserApi.getWindow(options.senderWindowId))?.state !== "fullscreen") {
      return false;
    }

    return await BrowserPopupUtils.openToolbarPopup(extensionUrlPath, options);
  }

  /**
   * Emits once when the toolbar popup opened with the passed key is no longer open. The browser has
   * no event for this, and the popup can be dismissed before the app in it has started.
   *
   * @param singleActionKey - The key the popup was opened with.
   */
  static singleActionToolbarPopupClosed$(singleActionKey: string): Observable<void> {
    return interval(TOOLBAR_POPUP_POLL_INTERVAL_MS).pipe(
      concatMap(() => BrowserPopupUtils.isSingleActionToolbarPopupOpen(singleActionKey)),
      filter((open) => !open),
      take(1),
      map((): void => undefined),
    );
  }

  /**
   * Asks the toolbar popup opened with the passed key to close itself, which only the popup can do.
   * Repeats the request for a while, as the app in the popup may not be listening yet.
   *
   * @param singleActionKey - The key the popup was opened with.
   */
  static async closeSingleActionToolbarPopup(singleActionKey: string): Promise<void> {
    for (let attempt = 0; attempt < TOOLBAR_POPUP_CLOSE_ATTEMPTS; attempt++) {
      if (!(await BrowserPopupUtils.isSingleActionToolbarPopupOpen(singleActionKey))) {
        return;
      }
      try {
        await BrowserApi.sendMessage(CLOSE_TOOLBAR_POPUP_COMMAND, { singleActionKey });
      } catch {
        // Nothing is listening, either because the app has not started or the popup has closed.
      }
      await new Promise((resolve) => setTimeout(resolve, TOOLBAR_POPUP_POLL_INTERVAL_MS));
    }
  }

  /**
   * Closes the passed window if it is the toolbar popup opened with the passed key.
   *
   * @param win - The passed window object.
   * @param singleActionKey - The key the popup was opened with.
   */
  static closeIfSingleActionToolbarPopup(win: Window, singleActionKey: string): void {
    if (
      BrowserPopupUtils.inToolbarPopup(win) &&
      BrowserPopupUtils.inSingleActionPopout(win, singleActionKey)
    ) {
      BrowserApi.closePopup(win);
    }
  }

  private static isSingleActionToolbarPopupOpen(singleActionKey: string): Promise<boolean> {
    return BrowserApi.isPopupOpenWithUrl(`singleActionPopout=${singleActionKey}`);
  }

  /**
   * Closes the single action popout window.
   *
   * @param popoutKey - The single action popout key used to identify the popout.
   * @param delayClose - The amount of time to wait before closing the popout. Defaults to 0.
   */
  static async closeSingleActionPopout(popoutKey: string, delayClose = 0): Promise<void> {
    const extensionUrl = chrome.runtime.getURL("popup/index.html");
    const tabs = await BrowserApi.tabsQuery({ url: `${extensionUrl}*` });
    for (const tab of tabs) {
      if (!tab.url.includes(`singleActionPopout=${popoutKey}`)) {
        continue;
      }

      setTimeout(() => BrowserApi.removeWindow(tab.windowId), delayClose);
    }
  }

  /**
   * Opens a popout window for the current page.
   * If the current page is set for the current tab, then the
   * popout window will be set for the vault items listing tab.
   *
   * @param win - The passed window object.
   * @param href - The href to open in the popout window.
   */
  static async openCurrentPagePopout(win: Window, href: string = null) {
    const popoutUrl = href || win.location.href;
    const parsedUrl = new URL(popoutUrl);
    let hashRoute = parsedUrl.hash;
    if (hashRoute.startsWith("#/tabs/current")) {
      hashRoute = "#/tabs/vault";
    }

    await BrowserPopupUtils.openPopout(`${parsedUrl.pathname}${hashRoute}`);

    if (BrowserPopupUtils.inPopup(win)) {
      BrowserApi.closePopup(win);
    }
  }

  /**
   * Closes the current popup or popout window from inside that window.
   *
   * @param win - The passed window object.
   */
  static async closeCurrentPopupOrPopout(win: Window): Promise<void> {
    if (BrowserPopupUtils.inPopup(win) || BrowserPopupUtils.inToolbarPopup(win)) {
      BrowserApi.closePopup(win);
      return;
    }

    if (BrowserPopupUtils.inPopout(win)) {
      const currentWindow = await BrowserApi.getWindow();
      if (currentWindow?.id != null) {
        await BrowserApi.removeWindow(currentWindow.id);
      }
    }
  }

  /**
   * Waits for the toolbar popup and any popout windows to close, polling up to the specified
   * timeout. Used before extension reload to prevent zombie views with invalidated contexts.
   *
   * @param timeoutMs - Maximum time to wait in milliseconds. Defaults to 1 second.
   * @returns Promise that resolves when all popup/popout views are closed or timeout is reached.
   */
  static async waitForAllPopupsClose(timeoutMs = 1000): Promise<void> {
    await firstValueFrom(
      interval(100).pipe(
        switchMap(() => BrowserApi.isAnyPopupOrPopoutOpen()),
        takeWhile((isOpen) => isOpen, true),
        filter((isOpen) => !isOpen),
        timeout({
          first: timeoutMs,
          with: () => of(true),
        }),
      ),
    );
  }

  /**
   * Returns the configured popup window width in pixels.
   *
   * Reads the user's stored width preference from localStorage when available (popup context),
   * falls back to chrome.storage.local for background/service-worker contexts, and finally
   * falls back to the default width.
   */
  private static async getPopupWidth(): Promise<number> {
    // Popup context: localStorage is synchronously available
    if (typeof localStorage !== "undefined") {
      const option = parsePopupWidthOption(localStorage.getItem(POPUP_WIDTH_STORAGE_KEY));
      if (option != null) {
        return PopupWidthOptions[option];
      }
    }

    // Background/service-worker context: read from chrome.storage.local
    // Key format is derived from the state framework: global_<stateDefinitionName>_<keyName>
    // Values are stored with a serialization wrapper: { "__json__": true, value: '"narrow"' }
    const chromeStorageKey = "global_popupStyle_popup-width";
    try {
      const result = await chrome.storage.local.get(chromeStorageKey);
      let storedWidth = result[chromeStorageKey];
      // Deserialize the state framework's serialization wrapper if present
      if (
        storedWidth != null &&
        storedWidth["__json__"] === true &&
        typeof storedWidth.value === "string"
      ) {
        storedWidth = JSON.parse(storedWidth.value);
      }
      const option = parsePopupWidthOption(storedWidth);
      if (option != null) {
        return PopupWidthOptions[option];
      }
    } catch {
      // Ignore storage errors and fall through to the default
    }

    return PopupWidthOptions.default;
  }

  /**
   * Identifies if a single action window is open based on the passed popoutKey.
   * Will focus the existing window, and close any other windows that might exist
   * with the same popout key.
   *
   * @param popoutKey - The single action popout key used to identify the popout.
   * @param windowInfo - The window info to use to update the existing window.
   * @param forceCloseExistingWindows - Identifies if the existing windows should be closed.
   */
  private static async isSingleActionPopoutOpen(
    popoutKey: string | undefined,
    windowInfo: chrome.windows.CreateData,
    forceCloseExistingWindows = false,
  ) {
    if (!popoutKey) {
      return false;
    }

    const extensionUrl = chrome.runtime.getURL("popup/index.html");
    const popoutTabs = (await BrowserApi.tabsQuery({ url: `${extensionUrl}*` })).filter((tab) =>
      tab.url.includes(`singleActionPopout=${popoutKey}`),
    );
    if (popoutTabs.length === 0) {
      return false;
    }

    if (!forceCloseExistingWindows) {
      // Update first, remove it from list
      const tab = popoutTabs.shift();
      await BrowserApi.updateWindowProperties(tab.windowId, {
        focused: true,
        width: windowInfo.width,
        height: windowInfo.height,
        top: windowInfo.top,
        left: windowInfo.left,
      });
    }

    popoutTabs.forEach((tab) => BrowserApi.removeWindow(tab.windowId));

    return true;
  }

  /**
   * Identifies if the url contains the specified search param and value.
   *
   * @param win - The passed window object.
   * @param searchParam - The search param to identify.
   * @param searchValue - The search value to identify.
   */
  private static urlContainsSearchParams(
    win: Window,
    searchParam: string,
    searchValue: string,
  ): boolean {
    return win.location.href.indexOf(`${searchParam}=${searchValue}`) > -1;
  }

  /**
   * Builds the popout url path. Ensures that the uilocation param is set to
   * `popout` and that the singleActionPopout param is set to the passed singleActionKey.
   *
   * @param extensionUrlPath - A relative path to the extension page. Example: "popup/index.html#/tabs/vault"
   * @param singleActionKey - The single action popout key used to identify the popout.
   */
  private static buildPopoutUrl(extensionUrlPath: string, singleActionKey: string) {
    const parsedUrl = new URL(chrome.runtime.getURL(extensionUrlPath));
    parsedUrl.searchParams.set("uilocation", "popout");

    if (singleActionKey) {
      parsedUrl.searchParams.set("singleActionPopout", singleActionKey);
    }

    return parsedUrl.toString();
  }
}
