import { lockAndReopen } from "../../../src/browser/account-switcher";
import { test } from "../../../src/browser/fixtures";
import { account } from "../../../src/credentials";
import { LockScreen } from "../../../src/lock-screen";
import { LoginPage } from "../../../src/login";

// The popup redirects to a tab route (/tabs/vault or /tabs/current) once unlocked.
const VAULT_URL = /#\/tabs\//;

test("unlocks with the master password after a lock", async ({ context, popup }) => {
  // Given a logged in user
  const login = new LoginPage(popup);
  await login.logIn();
  await login.waitForVault(VAULT_URL);

  // When the vault locks
  const lockedPopup = await lockAndReopen(context, popup);
  const lockScreen = new LockScreen(lockedPopup);
  await lockScreen.waitUntilShown();

  // Then the master password unlocks it
  await lockScreen.unlockWithMasterPassword(account().password);
  await new LoginPage(lockedPopup).waitForVault(VAULT_URL);
});
