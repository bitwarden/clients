import { clickWhenReady } from "../interactions";
import { LockScreen } from "../lock-screen";
import { poll, waitForUrl } from "../poll";
import { byTestId, xpathLiteral } from "../selectors";

import { ExtensionHandle } from "./fixtures";

// The popup header avatar, which opens the account switcher.
export const CURRENT_ACCOUNT_BUTTON = "current-account-button";
const LOCK_NOW_BUTTON = "account-switcher-lock-now-button";
const LOCK_ALL_BUTTON = '//button[contains(normalize-space(.), "Lock all")]';
const ADD_ACCOUNT_BUTTON = '//button[contains(normalize-space(.), "Add account")]';
const ACCOUNT_SWITCHER_URL = /#\/account-switcher/;
// Matches the lock screen's own wait, so "neither happened" fails instead of hanging.
const CLOSE_TIMEOUT_MS = 60_000;

/** Locks the active account from the popup's account switcher. */
export async function lockNow(driver: WebdriverIO.Browser) {
  await openAccountSwitcher(driver);
  await clickWhenReady(byTestId(driver, LOCK_NOW_BUTTON));
}

/** Resolves once the popup's window is gone, as the extension's restart closes it. */
export async function waitForPopupToClose(driver: WebdriverIO.Browser, popup: string) {
  await driver.waitUntil(async () => !(await driver.getWindowHandles()).includes(popup), {
    timeout: CLOSE_TIMEOUT_MS,
    timeoutMsg: "The popup never closed.",
  });
}

/**
 * Locks, then reopens the popup as the current window, as a user clicking the toolbar icon
 * again would: locking closes every popup and restarts the extension to wipe it from memory.
 */
export async function lockAndReopen(driver: WebdriverIO.Browser, extension: ExtensionHandle) {
  const popup = await driver.getWindowHandle();
  await lockNow(driver);
  await waitForPopupToClose(driver, popup);

  await extension.reopenPopup();
}

/** Opens the popup's account switcher, where the account options and the account list live. */
async function openAccountSwitcher(driver: WebdriverIO.Browser) {
  await byTestId(driver, CURRENT_ACCOUNT_BUTTON).click();
  await waitForUrl(driver, ACCOUNT_SWITCHER_URL);
}

/** Starts signing in another account from the popup's account switcher. */
export async function addAccount(driver: WebdriverIO.Browser) {
  await openAccountSwitcher(driver);
  await clickWhenReady(driver.$(ADD_ACCOUNT_BUTTON));
}

/**
 * Switches to the inactive account `email` from the popup's account switcher. Its row reads
 * "Switch to account <email> <server> (Locked)".
 */
export async function switchAccount(driver: WebdriverIO.Browser, email: string) {
  await openAccountSwitcher(driver);
  await clickWhenReady(
    driver.$(`//button[contains(., "Switch to account") and contains(., ${xpathLiteral(email)})]`),
  );
}

/**
 * Locks every account, leaving a popup showing the lock screen as the current window. Locking
 * ends in an extension restart unless something must survive in memory; a restart closes the
 * popup, so a fresh one is opened, as a user clicking the toolbar icon again would.
 */
export async function lockAll(driver: WebdriverIO.Browser, extension: ExtensionHandle) {
  const popup = await driver.getWindowHandle();
  const lockScreen = new LockScreen(driver);

  await openAccountSwitcher(driver);
  await clickWhenReady(driver.$(LOCK_ALL_BUTTON));

  // A call failing with the closing popup only means that outcome has not happened yet.
  const outcome = await poll<Outcome | undefined>(
    async () => {
      if (!(await driver.getWindowHandles()).includes(popup)) {
        return Outcome.Restarted;
      }
      return (await lockScreen.isShown()) ? Outcome.Locked : undefined;
    },
    (value) => value != null,
    { timeout: CLOSE_TIMEOUT_MS, message: "the popup to lock or restart" },
  );

  if (outcome === Outcome.Restarted) {
    await extension.reopenPopup();
    await lockScreen.waitUntilShown();
  }
}

const Outcome = Object.freeze({
  Restarted: "restarted",
  Locked: "locked",
} as const);
type Outcome = (typeof Outcome)[keyof typeof Outcome];
