import { test } from "../../../src/desktop/fixtures";
import { lockAll, LockOutcome, watchReload } from "../../../src/desktop/lock";
import { LockScreen } from "../../../src/lock-screen";
import { LoginPage } from "../../../src/login";

const VAULT_URL = /#\/vault/;

// Logging out from the app menu confirms in a native dialog, which Playwright cannot reach, so
// this logs out from the lock screen.
test("logs in again after logging out from the lock screen", async ({ app, window }) => {
  // Given a logged in user, locked
  const login = new LoginPage(window);
  await login.logIn();
  await login.waitForVault(VAULT_URL);
  const lockedWindow = await lockAll(app, window, LockOutcome.Reload);

  // When the user logs out from the lock screen
  const reload = watchReload(lockedWindow);
  await new LockScreen(lockedWindow).logOut();

  // Then the renderer reloads, and the user logs in again
  const reloadedWindow = await reload();
  const relogin = new LoginPage(reloadedWindow);
  await relogin.logIn();
  await relogin.waitForVault(VAULT_URL);
});
