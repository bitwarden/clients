import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { browser } from "@wdio/globals";

import { chromeCapabilities, chromeProfileOf, createChromeProfile } from "../capabilities";
import { BROWSER_BUILD_DIR, E2E_STATE_DIR } from "../paths";
import { poll } from "../poll";
import { byTestId } from "../selectors";

import { BrowserName, EXTENSION_SCHEME, FIREFOX_EXTENSION_UUID, popupPath } from "./extension";
import { dismissOnboardingBeforeActions } from "./onboarding";

// A copy of the build whose manifest grants nativeMessaging, see `NativeMessaging.Granted`.
const GRANTED_BUILD_DIR = resolve(E2E_STATE_DIR, "browser-build-native-messaging");
const NATIVE_MESSAGING_PERMISSION = "nativeMessaging";
const ONBOARDING_TIMEOUT_MS = 60_000;
const REOPEN_TIMEOUT_MS = 30_000;
const REOPEN_RETRY_MS = 100;

const EXTENSIONS_PAGE = "chrome://extensions";
const DEVELOPER_MODE_TOGGLE = "#devMode";
const POPUP_ROOT = "app-root";
// Shown until the popup has bootstrapped, which needs a running extension behind it.
const POPUP_LOADING_SPINNER = "#loading";
const POPUP_BOOT_TIMEOUT_MS = 10_000;
const LOGIN_EMAIL_INPUT = "login-email-input";
const SKIP_DEFAULT_MANAGER_BUTTON = "#default-password-manager-prompt_button_skip-for-now";
// Scoped to the carousel: the login page has a "Log in" button of its own.
const CAROUSEL_LOG_IN_BUTTON = '//app-intro-carousel//button[normalize-space(.)="Log in"]';

/** Whether the extension holds the optional nativeMessaging permission it needs to reach desktop. */
export const NativeMessaging = Object.freeze({
  Optional: "optional",
  // Granting asks through a Chromium prompt a test cannot answer, so the manifest requires it.
  Granted: "granted",
} as const);
export type NativeMessaging = (typeof NativeMessaging)[keyof typeof NativeMessaging];

export type ExtensionHandle = {
  /** URL of the extension popup, which a test opens as a full tab. */
  readonly popupUrl: string;
  /** Window handle of the popup the test opened last. */
  readonly popupWindow: string;
  /**
   * Opens the popup in a new tab, or in `window`, as the current window, once the extension
   * serves it. Use it after a lock closed the popup: lock restarts the whole extension
   * (BrowserProcessReloadService), and its pages fail to load meanwhile.
   */
  reopenPopup(window?: string): Promise<void>;
};

export type ExtensionOptions = {
  nativeMessaging?: NativeMessaging;
  /** The browser to install the extension in: the session's, or a multiremote instance of it. */
  driver?: WebdriverIO.Browser;
  /** Runs with each new Chrome profile folder before Chrome starts on it. */
  prepareProfile?: (profileDir: string) => Promise<void> | void;
};

export function currentBrowser(driver: WebdriverIO.Browser): BrowserName {
  const name = driver.capabilities.browserName?.toLowerCase();

  if (name !== "chrome" && name !== "firefox") {
    throw new Error(`The extension suite does not run on ${name}.`);
  }

  return name;
}

/**
 * Lock restarts the extension (chrome.runtime.reload), and Chrome turns a reloaded unpacked
 * extension off unless developer mode is on. Chrome rewrites its preferences on start, so flip
 * the toggle like a developer would.
 */
async function enableDeveloperMode(driver: WebdriverIO.Browser) {
  await driver.url(EXTENSIONS_PAGE);

  const toolbar = driver.$("extensions-manager").shadow$("extensions-toolbar");
  const toggle = toolbar.shadow$(DEVELOPER_MODE_TOGGLE);
  if (!(await toggle.getProperty("checked"))) {
    await toggle.click();
  }
  await driver.waitUntil(async () => toggle.getProperty("checked"), {
    timeoutMsg: "Developer mode did not turn on.",
  });

  await driver.url("about:blank");
}

/** Copies the Chrome build, moving nativeMessaging from optional to required permissions. */
function grantedBuild(): string {
  rmSync(GRANTED_BUILD_DIR, { recursive: true, force: true });
  cpSync(BROWSER_BUILD_DIR.chrome, GRANTED_BUILD_DIR, { recursive: true });

  const path = join(GRANTED_BUILD_DIR, "manifest.json");
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  manifest.optional_permissions = manifest.optional_permissions.filter(
    (p: string) => p !== NATIVE_MESSAGING_PERMISSION,
  );
  manifest.permissions.push(NATIVE_MESSAGING_PERMISSION);
  writeFileSync(path, JSON.stringify(manifest, null, 2));

  return GRANTED_BUILD_DIR;
}

/**
 * Starts a browser with no trace of the previous test. Chrome keeps the extension's storage in
 * its profile, so each Chrome starts on a new temporary profile, and the previous one is removed
 * once Chrome has exited. Firefox starts a new profile on its own.
 */
async function restartBrowser(
  driver: WebdriverIO.Browser,
  name: BrowserName,
  previousProfile: string | undefined,
  prepareProfile: (profileDir: string) => Promise<void> | void,
): Promise<string | undefined> {
  if (name !== "chrome") {
    await driver.reloadSession();
    return undefined;
  }

  await driver.deleteSession({ shutdownDriver: false });
  if (previousProfile != null) {
    rmSync(previousProfile, { recursive: true, force: true });
  }

  const profileDir = createChromeProfile();
  await prepareProfile(profileDir);
  await driver.reloadSession(chromeCapabilities(profileDir));

  return profileDir;
}

type Installation = { buildDir: string; popupUrl: string };

async function installExtension(
  driver: WebdriverIO.Browser,
  name: BrowserName,
  nativeMessaging: NativeMessaging,
): Promise<Installation> {
  if (nativeMessaging === NativeMessaging.Granted && name !== "chrome") {
    throw new Error("Only Chrome can be given the nativeMessaging permission ahead of time.");
  }

  const buildDir =
    nativeMessaging === NativeMessaging.Granted ? grantedBuild() : BROWSER_BUILD_DIR[name];
  const { extension } = await install(driver, buildDir);
  const host = name === "firefox" ? FIREFOX_EXTENSION_UUID : extension;
  const popupUrl = `${EXTENSION_SCHEME[name]}://${host}/${popupPath(BROWSER_BUILD_DIR[name])}`;

  return { buildDir, popupUrl };
}

function install(driver: WebdriverIO.Browser, buildDir: string) {
  return driver.webExtensionInstall({ extensionData: { type: "path", path: buildDir } });
}

/**
 * Opens the popup at `url` in a new tab, or in `window`, and makes it the current window, once
 * the extension serves it. The first tab is kept as an anchor: it keeps the browser alive when the
 * restart closes the popup, and it is the only tab left to switch to then.
 */
async function openPopup(driver: WebdriverIO.Browser, url: string, window?: string) {
  if (window == null) {
    const [anchor] = await driver.getWindowHandles();
    await driver.switchToWindow(anchor);
    await driver.newWindow("about:blank");
  } else {
    await driver.switchToWindow(window);
  }

  await driver.waitUntil(
    async () => {
      try {
        await driver.url(url);
        // A failed load shows an error page that still reports the requested URL.
        return await driver.$(POPUP_ROOT).isExisting();
      } catch {
        return false;
      }
    },
    {
      timeout: REOPEN_TIMEOUT_MS,
      interval: REOPEN_RETRY_MS,
      timeoutMsg: "The extension popup never loaded again.",
    },
  );
}

async function popupBooted(driver: WebdriverIO.Browser): Promise<boolean> {
  return driver
    .$(POPUP_LOADING_SPINNER)
    .waitForExist({ reverse: true, timeout: POPUP_BOOT_TIMEOUT_MS })
    .then(
      () => true,
      () => false,
    );
}

/**
 * The extension opens a welcome page once installed, in front of the popup. Behind another tab
 * the popup reports itself hidden, and a hidden page never finishes the route animations that
 * leave its buttons not interactable.
 */
export async function closeTabsOpenedByInstall(driver: WebdriverIO.Browser) {
  const popup = await driver.getWindowHandle();
  const [anchor] = await driver.getWindowHandles();

  for (const handle of await driver.getWindowHandles()) {
    if (handle !== popup && handle !== anchor) {
      await driver.switchToWindow(handle);
      await driver.closeWindow();
    }
  }

  await driver.switchToWindow(popup);
}

/**
 * A fresh install walks through onboarding, the "make Bitwarden your default password manager"
 * prompt, then the intro carousel, before it offers the login page.
 */
export async function reachLoginPage(driver: WebdriverIO.Browser) {
  dismissOnboardingBeforeActions(driver);
  // Queried on every look: an element resolved before it exists never turns up later.
  const targets = [
    () => byTestId(driver, LOGIN_EMAIL_INPUT),
    () => driver.$(SKIP_DEFAULT_MANAGER_BUTTON),
    () => driver.$(CAROUSEL_LOG_IN_BUTTON),
  ];
  const deadline = Date.now() + ONBOARDING_TIMEOUT_MS;

  while (Date.now() < deadline) {
    // Bootstrapping the popup runs state migrations, so each step takes a while to appear.
    const shown = await poll(
      async () => {
        for (const [index, target] of targets.entries()) {
          if (await target().isDisplayed()) {
            return index;
          }
        }
        return -1;
      },
      (index) => index >= 0,
      { timeout: ONBOARDING_TIMEOUT_MS, message: "the popup to show a login or onboarding step" },
    );

    if (shown === 0) {
      return;
    }

    await targets[shown]().click();
  }

  throw new Error("The extension popup never reached the login page.");
}

/**
 * Registers the hooks that give each test a fresh browser with the extension installed and its
 * popup open on the login page, as the current window. Locking closes the popup; get another
 * with {@link reopenPopup}.
 */
export function useExtension({
  nativeMessaging = NativeMessaging.Optional,
  driver = browser,
  prepareProfile = () => {},
}: ExtensionOptions = {}): ExtensionHandle {
  let installation: Installation | undefined;
  let popupWindow: string | undefined;
  let chromeProfile: string | undefined;

  const current = (): Installation => {
    if (installation == null) {
      throw new Error("The extension is installed only while a test runs.");
    }
    return installation;
  };

  const open = async (url: string, window?: string) => {
    await openPopup(driver, url, window);
    popupWindow = await driver.getWindowHandle();
  };

  beforeEach(async () => {
    const name = currentBrowser(driver);
    chromeProfile ??= chromeProfileOf(driver.requestedCapabilities as WebdriverIO.Capabilities);
    chromeProfile = await restartBrowser(driver, name, chromeProfile, prepareProfile);
    if (name === "chrome") {
      await enableDeveloperMode(driver);
    }
    installation = await installExtension(driver, name, nativeMessaging);
    await open(installation.popupUrl);
    await reachLoginPage(driver);
    await closeTabsOpenedByInstall(driver);
  });

  afterEach(() => {
    installation = undefined;
    popupWindow = undefined;
  });

  return {
    get popupUrl() {
      return current().popupUrl;
    },
    get popupWindow() {
      current();
      return popupWindow!;
    },
    async reopenPopup(window) {
      const { buildDir, popupUrl } = current();
      await open(popupUrl, window);

      // Firefox leaves a self-reloaded temporary add-on without a working background; installing
      // it again brings it back, with its storage.
      if (currentBrowser(driver) === "firefox" && !(await popupBooted(driver))) {
        await install(driver, buildDir);
        await open(popupUrl, window);
      }
    },
  };
}
