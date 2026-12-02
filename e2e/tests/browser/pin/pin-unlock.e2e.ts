import { browser, expect } from "@wdio/globals";

import { AccountSecurityPage } from "../../../src/browser/account-security";
import { lockAndReopen } from "../../../src/browser/account-switcher";
import { useExtension } from "../../../src/browser/fixtures";
import { EXTENSION_VAULT_URL, openExtensionVault } from "../../../src/browser/vault";
import { LockScreen } from "../../../src/lock-screen";
import { LoginPage } from "../../../src/login";

const PIN = "1234";

describe("PIN unlock", () => {
  const extension = useExtension();

  it("unlocks with a PIN once it is fully typed", async () => {
    const login = new LoginPage(browser);

    // Given a logged in user with a PIN
    await login.logIn();
    await login.waitForVault(EXTENSION_VAULT_URL);
    const settings = new AccountSecurityPage(browser);
    await settings.open(extension.popupUrl);
    await settings.setPin(PIN);
    await openExtensionVault(browser, extension);

    // When the vault locks
    await lockAndReopen(browser, extension);
    const lockScreen = new LockScreen(browser);
    await lockScreen.waitUntilShown();
    await expect(lockScreen.pinInput).toBeDisplayed();

    // Then typing the PIN unlocks it, without pressing Unlock
    await lockScreen.unlockWithPin(PIN);
    await login.waitForVault(EXTENSION_VAULT_URL);
  });
});
