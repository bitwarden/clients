import { AccountSecurityPage } from "../../../src/browser/account-security";
import { lockNow as lockExtensionNow } from "../../../src/browser/account-switcher";
import { useExtension } from "../../../src/browser/fixtures";
import { openExtensionVault } from "../../../src/browser/vault";
import { account } from "../../../src/credentials";
import { FeatureFlag } from "../../../src/feature-flags";
import { LockScreen } from "../../../src/lock-screen";
import { waitForUrl } from "../../../src/poll";
import {
  extensionBrowser,
  LOCK_URL,
  lockExtension,
  logInToExtension,
  logInToWeb,
  SYNC_TIMEOUT_MS,
  CROSS_CLIENT_TIMEOUT_MS,
} from "../../../src/shared/clients";
import { lockNow as lockWebNow } from "../../../src/web/account-menu";

/**
 * Web vault and extension lock and unlock together ("Sync unlock with web app", on by default).
 * The web vault is a tab of the extension's browser, which is where its content script runs.
 */

const FLAGS = [FeatureFlag.SharedUnlock, FeatureFlag.ContentScriptIpc];
const PIN = "1234";

describe("shared unlock between web vault and extension", function () {
  this.timeout(CROSS_CLIENT_TIMEOUT_MS);

  const driver = extensionBrowser();
  const extension = useExtension({ driver });
  let web: string;

  beforeEach(async () => {
    await logInToExtension(driver, extension, FLAGS);
    await openExtensionVault(driver, extension);

    web = await logInToWeb(driver, FLAGS);
  });

  it("locking the web vault locks the extension, unlocking the web vault unlocks the extension", async () => {
    // When the web vault locks
    await lockExtension(driver, extension, () => lockWebNow(driver));
    const extensionLock = new LockScreen(driver);
    await extensionLock.waitUntilShown();

    // Then unlocking the web vault unlocks the extension
    await driver.switchToWindow(web);
    const webLock = new LockScreen(driver);
    await webLock.waitUntilShown();
    await webLock.unlockWithMasterPassword(account().password);
    await driver.switchToWindow(extension.popupWindow);
    await extensionLock.waitUntilGone();
  });

  it("locking the extension locks the web vault, unlocking the extension unlocks the web vault", async () => {
    // When the extension locks
    await driver.switchToWindow(extension.popupWindow);
    await lockExtension(driver, extension, () => lockExtensionNow(driver));

    // Then the web vault locks, and unlocking the extension unlocks it
    await driver.switchToWindow(web);
    await waitForUrl(driver, LOCK_URL, { timeout: SYNC_TIMEOUT_MS });
    const webLock = new LockScreen(driver);
    await webLock.waitUntilShown();

    await driver.switchToWindow(extension.popupWindow);
    await new LockScreen(driver).unlockWithMasterPassword(account().password);
    await driver.switchToWindow(web);
    await webLock.waitUntilGone();
  });

  it("unlocking the extension with a PIN unlocks the web vault", async () => {
    // Given an extension PIN
    await driver.switchToWindow(extension.popupWindow);
    const settings = new AccountSecurityPage(driver);
    await settings.open(extension.popupUrl);
    await settings.setPin(PIN);

    // When the web vault locks
    await driver.switchToWindow(web);
    await lockExtension(driver, extension, () => lockWebNow(driver));

    await driver.switchToWindow(web);
    const webLock = new LockScreen(driver);
    await webLock.waitUntilShown();

    // Then unlocking the extension with the PIN unlocks the web vault
    await driver.switchToWindow(extension.popupWindow);
    await new LockScreen(driver).unlockWithPin(PIN);
    await driver.switchToWindow(web);
    await webLock.waitUntilGone();
  });
});
