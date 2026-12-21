// TESTING ONLY - DO NOT COMMIT. Observes the SDK encrypted migrator after login, sync and unlock.
import { account } from "../../src/credentials";
import { expect, test } from "../../src/desktop/fixtures";
import { lockAll, LockOutcome } from "../../src/desktop/lock";
import {
  collectLogs,
  now,
  report,
  waitForRun,
  watchMigrations,
} from "../../src/encrypted-migrator-probe";
import { LockScreen } from "../../src/lock-screen";
import { LoginPage } from "../../src/login";

const VAULT_URL = /#\/vault/;

test("desktop: encrypted migrator runs after login and unlock without disruption", async ({
  app,
  window,
}, testInfo) => {
  test.setTimeout(240_000);
  const lines: string[] = [];
  collectLogs(window, "renderer", lines);
  await watchMigrations(window);

  // Login (unlock + full sync)
  const login = new LoginPage(window);
  await login.logIn();
  await login.waitForVault(VAULT_URL);
  const loggedInAt = await now(window);
  const afterLogin = await waitForRun(window, 0);
  lines.push(`login: vault at ${loggedInAt} ms, runs: ${JSON.stringify(afterLogin)}`);

  // Unlock with the master password; lock reloads the renderer
  const lockedWindow = await lockAll(app, window, LockOutcome.Reload);
  collectLogs(lockedWindow, "renderer2", lines);
  await watchMigrations(lockedWindow);
  await new LockScreen(lockedWindow).unlockWithMasterPassword(account().password);
  await new LoginPage(lockedWindow).waitForVault(VAULT_URL);
  const unlockedAt = await now(lockedWindow);
  const afterUnlock = await waitForRun(lockedWindow, 0);
  lines.push(`unlock: vault at ${unlockedAt} ms, runs: ${JSON.stringify(afterUnlock)}`);

  // Still usable after the run
  await expect(lockedWindow).toHaveURL(VAULT_URL);
  await expect(lockedWindow.getByTestId("lock-screen")).not.toBeAttached();

  await report(testInfo, lines);
});
