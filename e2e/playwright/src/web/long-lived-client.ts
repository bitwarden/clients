import { Page } from "@playwright/test";

import { Account, account } from "../credentials";
import { LockScreen } from "../lock-screen";
import { LoginPage } from "../login";
import { enableLongLivedClient } from "../long-lived-client";

import { lockNow } from "./account-menu";
import { SETUP_EXTENSION_URL, skipExtensionSetup, skipOnboardingDialogs } from "./onboarding";

export const VAULT_URL = /#\/vault/;
export const LOGIN_URL = /#\/login/;
const LOCK_URL = /#\/lock/;
const POST_LOGIN_URL = new RegExp(`${VAULT_URL.source}|${SETUP_EXTENSION_URL.source}`);
const POST_LOGIN_TIMEOUT_MS = 60_000;

/** Turns the long-lived SDK client on from the login page, then logs in to the vault. */
export async function logInWithLongLivedClient(page: Page, user: Account = account()) {
  await skipOnboardingDialogs(page);
  await page.goto("/");
  await enableLongLivedClient(page);
  await logInFromLoginPage(page, user);
}

/** Logs in from the login page `page` shows, past the extension setup prompt, to the vault. */
export async function logInFromLoginPage(page: Page, user: Account) {
  const login = new LoginPage(page);
  await login.logIn(user);
  await page.waitForURL(POST_LOGIN_URL, { timeout: POST_LOGIN_TIMEOUT_MS });
  await skipExtensionSetup(page);
  await login.waitForVault(VAULT_URL);
}

/** Locks through the account menu, then unlocks with the master password, back to the vault. */
export async function lockAndUnlock(page: Page, password: string) {
  await lockNow(page);
  await page.waitForURL(LOCK_URL);
  const lockScreen = new LockScreen(page);
  await lockScreen.waitUntilShown();

  await lockScreen.unlockWithMasterPassword(password);
  await new LoginPage(page).waitForVault(VAULT_URL);
}
