import { Page } from "@playwright/test";

import { Account, account, secondAccount } from "../../../src/credentials";
import { expect, test } from "../../../src/desktop/fixtures";
import { lockAll, LockOutcome, watchReload } from "../../../src/desktop/lock";
import { DesktopSettings, enableEphemeralPin } from "../../../src/desktop/settings";
import { LockScreen } from "../../../src/lock-screen";
import { LoginPage } from "../../../src/login";
import { enableLongLivedClient, expectLongLivedClient } from "../../../src/long-lived-client";
import { skipOnboardingDialogs } from "../../../src/web/onboarding";

/**
 * Desktop with the long-lived SDK client on. Locking reloads the renderer, which starts a new SDK
 * service, unless an ephemeral PIN must survive in memory; then the user's client survives too.
 */

const VAULT_URL = /#\/vault/;
const PIN = "1234";

/** Turns the long-lived client on from the login page, then logs in to the vault. */
async function logInWithLongLivedClient(window: Page, user: Account = account()) {
  await enableLongLivedClient(window);
  const login = new LoginPage(window);
  await login.logIn(user);
  await login.waitForVault(VAULT_URL);
}

/** Logs out from the lock screen `window` shows, and returns the reloaded window. */
async function logOutFromLockScreen(window: Page): Promise<Page> {
  const reload = watchReload(window);
  await new LockScreen(window).logOut();
  const reloaded = await reload();
  await skipOnboardingDialogs(reloaded);
  return reloaded;
}

test("unlocks with a master password", async ({ app, window }) => {
  // Given a user logged in with the long-lived client on
  await logInWithLongLivedClient(window);

  // When the user locks, which reloads the renderer
  const lockedWindow = await lockAll(app, window, LockOutcome.Reload);
  await expectLongLivedClient(lockedWindow);

  // Then the master password unlocks the vault
  await new LockScreen(lockedWindow).unlockWithMasterPassword(account().password);
  await new LoginPage(lockedWindow).waitForVault(VAULT_URL);
});

test("unlocks the same session twice", async ({ app, window }) => {
  // Given a user logged in with the long-lived client on, with an ephemeral PIN, which keeps
  // locking from reloading the renderer
  await logInWithLongLivedClient(window);
  await enableEphemeralPin(app, window, PIN);

  for (let attempt = 0; attempt < 2; attempt++) {
    // When the user locks, without a reload
    const lockedWindow = await lockAll(app, window, LockOutcome.NoReload);

    // Then the PIN unlocks the vault, each time
    const lockScreen = new LockScreen(lockedWindow);
    await expect(lockScreen.pinInput).toBeVisible();
    await lockScreen.unlockWithPin(PIN);
    await new LoginPage(lockedWindow).waitForVault(VAULT_URL);
  }
});

test("unlocks with a PIN", async ({ app, window }) => {
  // Given a user logged in with the long-lived client on, with a PIN that survives a restart
  await logInWithLongLivedClient(window);
  const settings = new DesktopSettings(app, window);
  await settings.open();
  await settings.setPin(PIN);
  await settings.close();

  // When the user locks, which reloads the renderer
  const lockedWindow = await lockAll(app, window, LockOutcome.Reload);
  await expectLongLivedClient(lockedWindow);

  // Then the PIN unlocks the vault
  const lockScreen = new LockScreen(lockedWindow);
  await expect(lockScreen.pinInput).toBeVisible();
  await lockScreen.unlockWithPin(PIN);
  await new LoginPage(lockedWindow).waitForVault(VAULT_URL);
});

// Logging out from the app menu confirms in a native dialog, which Playwright cannot reach, so
// these log out from the lock screen.

test("logs in again after logging out", async ({ app, window }) => {
  // Given a user logged in with the long-lived client on, then locked
  await logInWithLongLivedClient(window);
  const lockedWindow = await lockAll(app, window, LockOutcome.Reload);

  // When the user logs out, which reloads the renderer again
  const loggedOutWindow = await logOutFromLockScreen(lockedWindow);

  // Then the same user logs in again, with the long-lived client still on
  await expectLongLivedClient(loggedOutWindow);
  const login = new LoginPage(loggedOutWindow);
  await login.logIn(account());
  await login.waitForVault(VAULT_URL);
});

test("logs in to another account after logging out", async ({ app, window }) => {
  // Given a user logged in with the long-lived client on, then locked
  await logInWithLongLivedClient(window);
  const lockedWindow = await lockAll(app, window, LockOutcome.Reload);

  // When the user logs out, which reloads the renderer again
  const loggedOutWindow = await logOutFromLockScreen(lockedWindow);

  // Then a second user logs in, with the long-lived client still on
  await expectLongLivedClient(loggedOutWindow);
  const login = new LoginPage(loggedOutWindow);
  await login.logIn(secondAccount());
  await login.waitForVault(VAULT_URL);
});
