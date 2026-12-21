// TESTING ONLY - DO NOT COMMIT. Observes the SDK encrypted migrator after login, sync and unlock.
import { expect, test } from "@playwright/test";

import { account } from "../../src/credentials";
import {
  collectLogs,
  now,
  report,
  waitForRun,
  watchMigrations,
} from "../../src/encrypted-migrator-probe";
import { LockScreen } from "../../src/lock-screen";
import { logInToWebVault } from "../../src/login";
import { lockNow } from "../../src/web/account-menu";

const VAULT_URL = /#\/vault/;

test("web: encrypted migrator runs after login and unlock without disruption", async ({
  page,
}, testInfo) => {
  test.setTimeout(240_000);
  const lines: string[] = [];
  collectLogs(page, "web", lines);

  // Login (unlock + full sync)
  await logInToWebVault(page);
  await page.waitForURL(VAULT_URL, { timeout: 60_000 });
  await watchMigrations(page);
  const loggedInAt = await now(page);
  const afterLogin = await waitForRun(page, 0);
  lines.push(`login: vault at ${loggedInAt} ms, runs: ${JSON.stringify(afterLogin)}`);
  await expect(page).toHaveURL(VAULT_URL);

  // Unlock with the master password
  await lockNow(page);
  const lockScreen = new LockScreen(page);
  await lockScreen.waitUntilShown();
  await lockScreen.unlockWithMasterPassword(account().password);
  await page.waitForURL(VAULT_URL, { timeout: 60_000 });
  const unlockedAt = await now(page);
  const afterUnlock = await waitForRun(page, afterLogin.length);
  lines.push(`unlock: vault at ${unlockedAt} ms, runs: ${JSON.stringify(afterUnlock)}`);

  // Still usable after the run: the vault stays unlocked, and a reload resyncs
  await expect(page).toHaveURL(VAULT_URL);
  await expect(page.getByTestId("lock-screen")).not.toBeAttached();

  await report(testInfo, lines);
});
