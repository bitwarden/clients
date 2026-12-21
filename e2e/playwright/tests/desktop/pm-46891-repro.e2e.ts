// PM-46891 TESTING ONLY - DO NOT COMMIT. Local reproduction against the local server and MSSQL.
import { execFileSync } from "node:child_process";

import { Page } from "@playwright/test";

import { automationDriver } from "../../src/automation-driver";
import { BiometricRequestType, Biometrics, test } from "../../src/desktop/biometrics";
import { expect } from "../../src/desktop/fixtures";
import { lockAll, LockOutcome } from "../../src/desktop/lock";
import { DesktopSettings } from "../../src/desktop/settings";
import { LockScreen } from "../../src/lock-screen";
import { LoginPage } from "../../src/login";

const VAULT_URL = /#\/vault/;
const ACCOUNT = {
  email: "pm46891-c@example.com",
  password: "Pm46891-Test-Password!",
  server: "https://localhost:8080",
};

// Restores the 100,000-iteration master password data captured at registration, like low_kdf.sh.
const LOWER_KDF_SQL = `
UPDATE u SET u.[Key] = s.[Key], u.MasterPassword = s.MasterPassword, u.Kdf = s.Kdf,
  u.KdfIterations = s.KdfIterations, u.KdfMemory = s.KdfMemory, u.KdfParallelism = s.KdfParallelism,
  u.MasterPasswordSalt = s.MasterPasswordSalt, u.RevisionDate = SYSUTCDATETIME(),
  u.AccountRevisionDate = SYSUTCDATETIME()
FROM [User] u JOIN dbo.PM46891_LowKdf s ON s.Id = u.Id;`;

function lowerServerKdf() {
  execFileSync("docker", [
    "exec",
    "bitwardenserver-mssql-1",
    "bash",
    "-c",
    `/opt/mssql-tools18/bin/sqlcmd -S localhost -U SA -P "$MSSQL_SA_PASSWORD" -C -d vault_dev -I -b -Q "${LOWER_KDF_SQL.replace(/\n/g, " ")}"`,
  ]);
}

async function serverIterations(): Promise<number> {
  const res = await fetch("http://localhost:33656/accounts/prelogin/password", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: ACCOUNT.email }),
  });
  return (await res.json()).kdfIterations;
}

async function localIterations(page: Page): Promise<number | undefined> {
  const state = automationDriver<{
    readGlobal(a: object): Promise<string>;
    readUser(id: string, a: object): Promise<{ iterations: number } | null>;
  }>(page, "state");
  const userId = await state.readGlobal({ stateName: "account", key: "activeAccountId" });
  return (await state.readUser(userId, { stateName: "kdfConfig", key: "kdfConfig" }))?.iterations;
}

async function dismissed(page: Page): Promise<unknown> {
  const state = automationDriver<{
    readGlobal(a: object): Promise<string>;
    readUser(id: string, a: object): Promise<unknown>;
  }>(page, "state");
  const userId = await state.readGlobal({ stateName: "account", key: "activeAccountId" });
  return state.readUser(userId, {
    stateName: "encryptedMigration",
    key: "encryptedMigrationDismissed",
  });
}

// ALL_NET=1 records every request to the server, not only the sync ones.
const NET_FILTER =
  process.env.ALL_NET === "1"
    ? /localhost:8080\/(api|identity|notifications|events|icons)\//
    : /revision-date|\/api\/sync/;
const capturedPages = new WeakSet<Page>();
function captureLogs(page: Page, logs: string[]) {
  if (capturedPages.has(page)) {
    return;
  }
  capturedPages.add(page);
  page.on("response", (r) => {
    if (NET_FILTER.test(r.url())) {
      logs.push(`[${new Date().toISOString()}] net: ${r.status()} ${new URL(r.url()).pathname}`);
    }
  });
  page.on("requestfailed", (r) => {
    if (NET_FILTER.test(r.url())) {
      logs.push(`[${new Date().toISOString()}] net: FAILED ${r.failure()?.errorText} ${r.url()}`);
    }
  });
  page.on("console", (m) => {
    const text = m.text();
    if (/Migrat|Kdf|KDF|Vault unlocked|sync/i.test(text)) {
      logs.push(`[${new Date().toISOString()}] ${m.type()}: ${text}`);
    }
  });
}

test("PM-46891: biometric unlock with a below-minimum KDF prompts for the master password", async ({
  app,
  window,
  biometrics,
}) => {
  test.setTimeout(240_000);
  const logs: string[] = [];
  captureLogs(window, logs);

  const v2Flag = process.env.V2_FLAG; // "before" | "after" login | unset
  const setV2Flag = (page: Page) =>
    automationDriver<{ set(f: string, v: boolean): Promise<void> }>(page, "featureFlags").set(
      "force-upgrade-v2-encryption",
      true,
    );
  if (v2Flag === "before") {
    await setV2Flag(window);
  }

  const login = new LoginPage(window);
  await login.logIn(ACCOUNT);
  await login.waitForVault(VAULT_URL);
  // Logging in with the master password upgrades the KDF, as the bug report's precondition starts from.
  await expect.poll(serverIterations, { timeout: 60_000 }).toBe(600_000);

  if (v2Flag === "after") {
    await setV2Flag(window);
  }
  const settings = new DesktopSettings(app, window);
  await settings.open();
  await settings.enableBiometrics(biometrics);
  const ephemeralPin = process.env.EPHEMERAL_PIN === "1";
  if (ephemeralPin) {
    const dialog = window.getByTestId("settings-dialog");
    await dialog.getByTestId("settings-pin-checkbox").check();
    const setPin = window.getByTestId("set-pin-dialog");
    await setPin.getByTestId("set-pin-input").fill("1234");
    await expect(setPin.getByTestId("set-pin-require-master-password-checkbox")).toBeChecked();
    await setPin.getByTestId("set-pin-submit-button").click();
    await expect(setPin).toBeHidden();
  }
  await settings.close();

  // Steps 2-3: lower the KDF on the server, then sync.
  lowerServerKdf();
  expect(await serverIterations()).toBe(100_000);
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()!.getMenuItemById("syncNow")!.click());
  await expect.poll(() => localIterations(window), { timeout: 30_000 }).toBe(100_000);

  // The sync on the vault route already raises the prompt; leave it open, as a user who locks right away.
  const openPrompt = window.locator('input[formcontrolname="masterPassword"]');
  await expect(openPrompt).toBeVisible({ timeout: 30_000 });
  logs.push(`prompt open before lock, dismissed=${JSON.stringify(await dismissed(window))}`);

  if (process.env.LATER === "1") {
    // The user answers "Later"; no lock, no biometrics.
    captureLogs(window, logs);
    const observeMs = Number(process.env.OBSERVE_MS ?? 10_000);
    if (process.env.NO_RATE_LIMIT === "1") {
      // Stands in for a self-hosted server, which has no rate limiting: answer revision-date
      // locally with an unchanged revision date.
      const revisionDate = String(Date.now() - 3_600_000);
      await window.route("**/accounts/revision-date", (route) =>
        route.fulfill({ status: 200, contentType: "application/json", body: revisionDate }),
      );
    }
    const promptOpenMs = Number(process.env.PROMPT_OPEN_MS ?? 0);
    if (promptOpenMs > 0) {
      logs.push(`[${new Date().toISOString()}] MARK prompt open, no action`);
      await window.waitForTimeout(promptOpenMs);
    }
    logs.push(`[${new Date().toISOString()}] MARK later`);
    await window.getByRole("button", { name: "Later", exact: true }).click();
    await window.waitForTimeout(observeMs);
    logs.push(
      `after Later: prompts open=${await window.locator('input[formcontrolname="masterPassword"]').count()}, dismissed=${JSON.stringify(await dismissed(window))}`,
    );
    if (process.env.MP_UNLOCK === "1") {
      // Lock while the loop runs, then unlock with the master password.
      logs.push(`[${new Date().toISOString()}] MARK lock`);
      const relocked = await lockAll(app, window, LockOutcome.Reload);
      captureLogs(relocked, logs);
      logs.push(`dismissed after lock=${JSON.stringify(await dismissed(relocked))}`);
      // The biometric option is the default; its "Unlock with master password" button has no test id.
      await relocked.getByRole("button", { name: "Unlock with master password" }).click();
      logs.push(`[${new Date().toISOString()}] MARK master password unlock`);
      await new LockScreen(relocked).unlockWithMasterPassword(ACCOUNT.password);
      await relocked.waitForURL(VAULT_URL);
      await relocked.waitForTimeout(10_000);
      logs.push(
        `local iterations=${await localIterations(relocked)}, server iterations=${await serverIterations()}`,
      );
    }
    logs.push(`[${new Date().toISOString()}] MARK end`);
    // eslint-disable-next-line no-console
    console.log(logs.join("\n"));
    return;
  }

  // Steps 4-5: lock, unlock with biometrics.
  const lockedWindow = await lockAll(
    app,
    window,
    ephemeralPin ? LockOutcome.NoReload : LockOutcome.Reload,
  );
  captureLogs(lockedWindow, logs);
  logs.push(`after lock, dismissed=${JSON.stringify(await dismissed(lockedWindow))}`);
  const lockedBiometrics = new Biometrics(lockedWindow);
  const unlock = lockedWindow.getByTestId("lock-biometric-unlock-button");
  await expect(unlock).toBeEnabled();
  await unlock.click();
  await lockedBiometrics.approveNext(BiometricRequestType.Unlock);
  await lockedWindow.waitForURL(VAULT_URL);

  if (process.env.LOOP_RESTART === "1") {
    // Wait for the rate limit to stop the loop, let the 1-minute window pass, then sync once.
    await expect
      .poll(() => logs.some((l) => l.includes("net: 429")), { timeout: 30_000 })
      .toBe(true);
    logs.push(`[${new Date().toISOString()}] MARK rate limited`);
    await lockedWindow.waitForTimeout(65_000);
    logs.push(`[${new Date().toISOString()}] MARK manual sync`);
    await app.evaluate(({ Menu }) =>
      Menu.getApplicationMenu()!.getMenuItemById("syncNow")!.click(),
    );
    await lockedWindow.waitForTimeout(10_000);
    logs.push(`[${new Date().toISOString()}] MARK end`);
  }

  try {
    const prompt = lockedWindow.getByRole("dialog").filter({
      has: lockedWindow.locator('input[formcontrolname="masterPassword"]'),
    });
    await expect(prompt).toBeVisible({ timeout: 30_000 });
    await prompt.locator('input[formcontrolname="masterPassword"]').fill(ACCOUNT.password);
    await prompt.locator('button[type="submit"]').click();
    await expect.poll(serverIterations, { timeout: 60_000 }).toBe(600_000);
  } finally {
    // eslint-disable-next-line no-console
    console.log(
      `local iterations: ${await localIterations(lockedWindow)}, server iterations: ${await serverIterations()}\n` +
        logs.join("\n"),
    );
  }
});
