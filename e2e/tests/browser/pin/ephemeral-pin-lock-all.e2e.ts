import { browser, expect } from "@wdio/globals";

import { enableEphemeralPin } from "../../../src/browser/account-security";
import { addAccount, lockAll, switchAccount } from "../../../src/browser/account-switcher";
import { useExtension } from "../../../src/browser/fixtures";
import { EXTENSION_VAULT_URL } from "../../../src/browser/vault";
import { account, secondAccount } from "../../../src/credentials";
import { LockScreen } from "../../../src/lock-screen";
import { LoginPage } from "../../../src/login";

const PIN = "1234";

describe("ephemeral PIN", () => {
  const extension = useExtension();

  it("keeps an inactive account's ephemeral PIN when locking all accounts", async () => {
    const pinUser = secondAccount();
    const login = new LoginPage(browser);

    // Given an account with an ephemeral PIN, unlocked in this session
    await login.logIn(pinUser);
    await login.waitForVault(EXTENSION_VAULT_URL);
    await enableEphemeralPin(browser, PIN);

    // And an active account without a PIN
    await addAccount(browser);
    await login.logIn(account());
    await login.waitForVault(EXTENSION_VAULT_URL);

    // When the user locks all accounts
    await lockAll(browser, extension);

    // Then the PIN account still unlocks with its PIN
    await switchAccount(browser, pinUser.email);
    const lockScreen = new LockScreen(browser);
    await lockScreen.waitUntilShown();
    await expect(lockScreen.pinInput).toBeDisplayed();
    await lockScreen.unlockWithPin(PIN);
    await login.waitForVault(EXTENSION_VAULT_URL);
  });
});
