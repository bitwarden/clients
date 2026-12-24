import { randomUUID } from "node:crypto";

import { expect, Page } from "@playwright/test";

import { Account } from "../../src/credentials";
import { logInToWebVault } from "../../src/login";
import { test } from "../../src/seeder/fixtures";
import { seededAccount, SingleUserScene } from "../../src/seeder/scenes/single-user.scene";
import { syncAfterUnlock } from "../../src/web/device-approvals";
import { upgradeToUserEncryptionV2WithMasterPassword } from "../../src/web/user-encryption";

const LOGIN_EMAIL_INPUT = "login-email-input";
const LOG_OUT_BUTTON = "sync-replay-warning-log-out-button";
const IGNORE_BUTTON = "sync-replay-warning-ignore-button";

const VAULT_URL = /#\/vault/;
const NOTIFICATIONS_SOCKET = /\/hub\?/;
const isSyncUrl = (url: URL) => url.pathname === "/api/sync";

/** Two logins, a key rotation and up to two unlocks. */
const REPLAY_TIMEOUT_MS = 240_000;

/**
 * Logs `account` in after its upgrade to user encryption V2, then has the server answer every
 * sync with the response recorded before the upgrade.
 */
async function replaySyncFromBeforeUpgrade(
  page: Page,
  user: { account: Account; userId: string },
): Promise<void> {
  const v1Sync = page
    .waitForResponse((response) => isSyncUrl(new URL(response.url())))
    .then((response) => response.text());
  await upgradeToUserEncryptionV2WithMasterPassword(page, user, "Skip");
  const body = await v1Sync;

  // The key rotation also logs the user out with a push notification, which can arrive after the
  // next login. A socket that never answers keeps it away.
  await page.routeWebSocket(NOTIFICATIONS_SOCKET, () => {});

  // The sync at login stores the V2 account cryptographic state that the replay conflicts with.
  await logInToWebVault(page, user.account);

  await page.route(isSyncUrl, (route) => route.fulfill({ contentType: "application/json", body }));
}

test.describe("when the server replays a sync from before the V2 upgrade", () => {
  let account: Account;

  test.beforeEach(async ({ page, play }) => {
    test.setTimeout(REPLAY_TIMEOUT_MS);

    // Given a user who upgraded to user encryption V2, and a server that replays their V1 state
    const user = await play.scene(
      new SingleUserScene({ email: "replay@example.com", password: randomUUID() }),
    );
    account = seededAccount(user);
    await replaySyncFromBeforeUpgrade(page, { account, userId: user.result.userId });

    // When the web vault syncs
    await syncAfterUnlock(page, account);
  });

  test("ignoring the warning keeps the vault open until the next unlock", async ({ page }) => {
    // Then a warning shows, and ignoring it leaves the user in the vault
    await page.getByTestId(IGNORE_BUTTON).click();
    await expect(page.getByTestId(IGNORE_BUTTON)).toBeHidden();
    await expect(page).toHaveURL(VAULT_URL);

    // And the warning returns after the next unlock, since locking reloads the web vault
    await syncAfterUnlock(page, account);
    await expect(page.getByTestId(IGNORE_BUTTON)).toBeVisible();
  });

  test("logging out from the warning returns to the login page", async ({ page }) => {
    // Then a warning shows, and its log out button logs the user out
    await page.getByTestId(LOG_OUT_BUTTON).click();
    await expect(page.getByTestId(LOGIN_EMAIL_INPUT)).toBeVisible();
  });
});
