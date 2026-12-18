import { expect, test } from "@playwright/test";

import { account, secondAccount } from "../../../src/credentials";
import { expectLongLivedClient } from "../../../src/long-lived-client";
import { logOut } from "../../../src/web/account-menu";
import {
  lockAndUnlock,
  LOGIN_URL,
  logInFromLoginPage,
  logInWithLongLivedClient,
  VAULT_URL,
} from "../../../src/web/long-lived-client";

/**
 * The web vault with the long-lived SDK client on. Locking keeps the page, and with it the user's
 * client; logging out reloads the page.
 */

test("unlocks with a master password", async ({ page }) => {
  // Given a user logged in with the long-lived client on
  await logInWithLongLivedClient(page);

  // When the user locks and unlocks with their master password
  // Then the vault opens again
  await lockAndUnlock(page, account().password);
});

test("unlocks the same session twice", async ({ page }) => {
  // Given a user logged in with the long-lived client on
  await logInWithLongLivedClient(page);

  // When the user locks and unlocks, then does it again on the same page
  await lockAndUnlock(page, account().password);
  await lockAndUnlock(page, account().password);

  // Then the vault is still open
  await expect(page).toHaveURL(VAULT_URL);
});

test("logs in again after logging out", async ({ page }) => {
  // Given a user logged in with the long-lived client on
  await logInWithLongLivedClient(page);

  // When the user logs out, which reloads the page
  await logOut(page);
  await page.waitForURL(LOGIN_URL);

  // Then the same user logs in again, with the long-lived client still on
  await expectLongLivedClient(page);
  await logInFromLoginPage(page, account());
});

test("logs in to another account after logging out", async ({ page }) => {
  // Given a user logged in with the long-lived client on
  await logInWithLongLivedClient(page);

  // When the user logs out, which reloads the page
  await logOut(page);
  await page.waitForURL(LOGIN_URL);

  // Then a second user logs in on the same page, with the long-lived client still on
  await expectLongLivedClient(page);
  await logInFromLoginPage(page, secondAccount());
});
