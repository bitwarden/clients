import { browser } from "@wdio/globals";

import { waitForPopupToClose } from "../browser/account-switcher";
import { closeTabsOpenedByInstall, ExtensionHandle, reachLoginPage } from "../browser/fixtures";
import { EXTENSION_VAULT_URL } from "../browser/vault";
import { dismissVaultOverlays } from "../desktop/fixtures";
import { enableFlags, FeatureFlag } from "../feature-flags";
import { LockScreen } from "../lock-screen";
import { LoginPage, logInToWebVault } from "../login";
import { poll, waitForUrl } from "../poll";

import { DESKTOP_INSTANCE, EXTENSION_INSTANCE } from "./instances";

export const DESKTOP_VAULT_URL = /#\/vault/;
export const LOCK_URL = /#\/lock/;

/**
 * A lock or unlock reaches the other client on the next sync, at most 5 s apart, and web ↔
 * desktop relays through the extension (libs/common/src/key-management/shared-unlock).
 */
export const SYNC_TIMEOUT_MS = 30_000;

/** A test logs in to two clients and waits for locks to sync, which exceeds the suite's default. */
export const CROSS_CLIENT_TIMEOUT_MS = 300_000;

// Logged by the extension's DesktopIpcTransport once the handshake with desktop completed.
const DESKTOP_CONNECTED_LOG = "[IPC] Connected to Bitwarden Desktop App with version";
const DESKTOP_CONNECT_TIMEOUT_MS = 30_000;

/**
 * A multiremote instance that is looked up on every use. The one `getInstance` returns while specs
 * load is not the instance the tests run with, and a spec's fixtures are registered while loading.
 */
function instance(name: string): WebdriverIO.Browser {
  const lookup = () => (browser as unknown as WebdriverIO.MultiRemoteBrowser).getInstance(name);

  return new Proxy({} as WebdriverIO.Browser, {
    get: (_, property) => {
      const target = lookup();
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

/** The Chrome of wdio.shared.conf.ts, which runs the extension and the web vault tabs. */
export function extensionBrowser(): WebdriverIO.Browser {
  return instance(EXTENSION_INSTANCE);
}

/** The desktop app of wdio.shared.conf.ts. */
export function desktopApp(): WebdriverIO.Browser {
  return instance(DESKTOP_INSTANCE);
}

/**
 * Turns `flags` on in the extension, then logs in, leaving the popup on the vault. The extension
 * reloads first: it reads the IPC content script flag once on start. A reload leaves the popup's
 * tab on Chrome's new tab page, so the popup reopens in it.
 */
export async function logInToExtension(
  driver: WebdriverIO.Browser,
  extension: ExtensionHandle,
  flags: FeatureFlag[],
) {
  const popup = extension.popupWindow;
  await enableFlags(driver, flags);

  // `chrome` only exists in extension pages, which the test types do not describe. The reload
  // may close the page before `execute` returns.
  await driver
    .execute(() => (globalThis as any).chrome.runtime.reload())
    .catch((): void => undefined);
  await driver.switchToWindow(popup);
  await waitForUrl(driver, /^chrome:\/\/new-tab-page/);
  await closeTabsOpenedByInstall(driver);

  await extension.reopenPopup(popup);
  await reachLoginPage(driver);

  const login = new LoginPage(driver);
  await login.logIn();
  await login.waitForVault(EXTENSION_VAULT_URL);
}

/**
 * Logs in to the web vault in a new tab, which becomes the current window, and returns its
 * handle. Open it after the extension started, for its content script.
 */
export async function logInToWeb(
  driver: WebdriverIO.Browser,
  flags: FeatureFlag[],
): Promise<string> {
  await driver.newWindow("about:blank");
  await logInToWebVault(driver);
  await enableFlags(driver, flags);

  return driver.getWindowHandle();
}

/** Turns `flags` on in the desktop app, then logs in. */
export async function logInToDesktop(driver: WebdriverIO.Browser, flags: FeatureFlag[]) {
  await enableFlags(driver, flags);

  const login = new LoginPage(driver);
  await login.logIn();
  await login.waitForVault(DESKTOP_VAULT_URL);
  await dismissVaultOverlays(driver);
}

/**
 * Waits for the next extension instance to reach desktop. Call before it starts, e.g. before
 * locking. Until then the extension reports desktop biometrics as DesktopDisconnected.
 */
export function desktopConnected(driver: WebdriverIO.Browser): () => Promise<void> {
  let connected = false;
  const listen = (entry: { text?: string }) => {
    connected ||= entry.text?.includes(DESKTOP_CONNECTED_LOG) ?? false;
  };
  driver.on("log.entryAdded", listen);

  return async () => {
    try {
      await poll(async () => connected, Boolean, {
        timeout: DESKTOP_CONNECT_TIMEOUT_MS,
        message: "the extension to connect to desktop",
      });
    } finally {
      driver.off("log.entryAdded", listen);
    }
  };
}

/**
 * Runs `lock`, which locks the extension directly or through shared unlock, and waits for the
 * extension to restart, which closes its popup. Reopens the popup on the lock screen.
 */
export async function lockExtension(
  driver: WebdriverIO.Browser,
  extension: ExtensionHandle,
  lock: () => Promise<void>,
) {
  const popup = extension.popupWindow;
  await lock();
  await waitForPopupToClose(driver, popup);

  await extension.reopenPopup();
  await waitForUrl(driver, LOCK_URL);
  await new LockScreen(driver).waitUntilShown();
}
