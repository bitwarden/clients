// TESTING ONLY - DO NOT COMMIT. Observes the SDK encrypted migrator after login, sync and unlock.
import { BrowserContext, Worker } from "@playwright/test";

import { lockAndReopen } from "../../src/browser/account-switcher";
import { expect, popupUrl, test } from "../../src/browser/fixtures";
import { account } from "../../src/credentials";
import {
  collectLogs,
  measures,
  migrationEntries,
  now,
  report,
  waitForRun,
  watchMigrations,
} from "../../src/encrypted-migrator-probe";
import { LockScreen } from "../../src/lock-screen";
import { LoginPage } from "../../src/login";

const VAULT_URL = /#\/tabs\//;

async function backgroundWorker(context: BrowserContext): Promise<Worker> {
  await expect.poll(() => context.serviceWorkers().length, { timeout: 30_000 }).toBeGreaterThan(0);
  return context.serviceWorkers().at(-1)!;
}

test("browser: encrypted migrator runs after login and unlock without disruption", async ({
  context,
  popup,
}, testInfo) => {
  test.setTimeout(240_000);
  const lines: string[] = [];
  collectLogs(popup, "popup", lines);
  const worker = await backgroundWorker(context);
  collectLogs(worker, "background", lines);
  await watchMigrations(worker);
  await watchMigrations(popup);

  // Login (unlock + full sync)
  const login = new LoginPage(popup);
  await login.logIn();
  await login.waitForVault(VAULT_URL);
  const loggedInAt = await now(worker);
  const afterLogin = await waitForRun(worker, 0);
  lines.push(`login: vault at ${loggedInAt} ms (background clock)`);
  lines.push(`login background runs: ${JSON.stringify(afterLogin)}`);
  lines.push(`login popup runs: ${JSON.stringify(measures(await migrationEntries(popup)))}`);
  await expect(popup).toHaveURL(VAULT_URL);

  // Unlock with the master password; lock restarts the extension
  const url = await popupUrl(context);
  const lockedPopup = await lockAndReopen(context, popup);
  const restartedWorker = await backgroundWorker(context);
  collectLogs(lockedPopup, "popup2", lines);
  collectLogs(restartedWorker, "background2", lines);
  await watchMigrations(restartedWorker);
  await watchMigrations(lockedPopup);
  const lockScreen = new LockScreen(lockedPopup);
  await lockScreen.waitUntilShown();
  await lockScreen.unlockWithMasterPassword(account().password);
  await new LoginPage(lockedPopup).waitForVault(VAULT_URL);
  const unlockedAt = await now(restartedWorker);
  const afterUnlock = await waitForRun(restartedWorker, 0);
  lines.push(`unlock: vault at ${unlockedAt} ms (background clock)`);
  lines.push(`unlock background runs: ${JSON.stringify(afterUnlock)}`);
  lines.push(`unlock popup runs: ${JSON.stringify(measures(await migrationEntries(lockedPopup)))}`);

  // Still usable after the run: a fresh popup opens on the unlocked vault
  const reopened = await context.newPage();
  await reopened.goto(url);
  await new LoginPage(reopened).waitForVault(VAULT_URL);
  await expect(reopened.getByTestId("lock-screen")).not.toBeAttached();

  await report(testInfo, lines);
});
