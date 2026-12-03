import { browser, expect } from "@wdio/globals";

import { account, secondAccount } from "../../../src/credentials";
import { addAccount, switchAccount } from "../../../src/desktop/account-switcher";
import { dismissVaultOverlays, useDesktop } from "../../../src/desktop/fixtures";
import { lockAll, LockOutcome } from "../../../src/desktop/lock";
import { enableEphemeralPin } from "../../../src/desktop/settings";
import { LockScreen } from "../../../src/lock-screen";
import { LoginPage } from "../../../src/login";

const VAULT_URL = /#\/vault/;
const PIN = "1234";

describe("ephemeral PIN", () => {
  useDesktop();

  it("keeps an inactive account's ephemeral PIN when locking all accounts", async () => {
    const pinUser = secondAccount();
    const login = new LoginPage(browser);

    // Given an account with an ephemeral PIN, unlocked in this session
    await login.logIn(pinUser);
    await login.waitForVault(VAULT_URL);
    await dismissVaultOverlays(browser);
    await enableEphemeralPin(browser, PIN);

    // And an active account without a PIN
    await addAccount(browser);
    await login.logIn(account());
    await login.waitForVault(VAULT_URL);
    await dismissVaultOverlays(browser);

    // When the user locks all accounts, which must not reload: that would wipe the PIN
    await lockAll(browser, LockOutcome.NoReload);

    // Then the PIN account still unlocks with its PIN
    await switchAccount(browser, pinUser.email);
    const lockScreen = new LockScreen(browser);
    await expect(lockScreen.pinInput).toBeDisplayed();
    await lockScreen.unlockWithPin(PIN);
    await login.waitForVault(VAULT_URL);
  });
});
