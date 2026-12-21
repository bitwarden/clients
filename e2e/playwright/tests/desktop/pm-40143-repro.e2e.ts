// PM-40143 (GitHub #21755) TESTING ONLY - DO NOT COMMIT. Timeout action reverts from "Log out" to "Lock".
import { ElectronApplication, Page } from "@playwright/test";

import { automationDriver } from "../../src/automation-driver";
import { expect, reloadedWindow, test } from "../../src/desktop/fixtures";
import { watchReload } from "../../src/desktop/lock";
import { DesktopSettings } from "../../src/desktop/settings";
import { LoginPage } from "../../src/login";

const VAULT_URL = /#\/vault/;
const LOGIN_URL = /#\/login/;
const ACTION_ADDRESS = { stateName: "vaultTimeoutSettings", key: "vaultTimeoutAction" };
const TIMEOUT_ADDRESS = { stateName: "vaultTimeoutSettings", key: "vaultTimeout" };

type StateDriver = {
  readGlobal(a: object): Promise<unknown>;
  readUser(id: string, a: object): Promise<unknown>;
};

function state(page: Page) {
  return automationDriver<StateDriver>(page, "state");
}

async function activeUserId(page: Page): Promise<string> {
  return (await state(page).readGlobal({ stateName: "account", key: "activeAccountId" })) as string;
}

/** What powerMonitor reports when the OS screen locks, e.g. on sleep. */
async function systemLock(app: ElectronApplication) {
  await app.evaluate(({ powerMonitor }) => powerMonitor.emit("lock-screen"));
}

test("PM-40143: a system lock while logged out resets the timeout action to Lock", async ({
  app,
  window: initialWindow,
}) => {
  test.setTimeout(180_000);
  const logs: string[] = [];
  const capture = (page: Page) => page.on("console", (m) => logs.push(`${m.type()}: ${m.text()}`));
  let window = initialWindow;
  capture(window);

  const login = new LoginPage(window);
  await login.logIn();
  await login.waitForVault(VAULT_URL);
  const userId = await activeUserId(window);

  // Timeout "On system lock", action "Log out", as in the bug report.
  const settings = new DesktopSettings(app, window);
  await settings.open();
  const dialog = window.getByTestId("settings-dialog");
  await dialog.getByRole("combobox", { name: "Timeout", exact: true }).click();
  await window.getByRole("option", { name: "On system lock" }).click();
  await expect.poll(() => state(window).readUser(userId, TIMEOUT_ADDRESS)).toBe("onLocked");

  await dialog.getByRole("combobox", { name: "Timeout action" }).click();
  await window.getByRole("option", { name: "Log out" }).click();
  await window.getByRole("button", { name: "Yes" }).click();
  await expect.poll(() => state(window).readUser(userId, ACTION_ADDRESS)).toBe("logOut");
  await settings.close();

  // First system lock: logs out, as configured. Logging out reloads the renderer.
  const reload = watchReload(window);
  await systemLock(app);
  window = await reload();
  capture(window);
  await window.waitForURL(LOGIN_URL, { timeout: 30_000 });
  expect(await state(window).readUser(userId, ACTION_ADDRESS)).toBe("logOut");

  // Second system lock while logged out, e.g. the screen locking again before the next login.
  // Without the fix, the logged-out account is logged out again, which reloads the renderer.
  const secondCrash = window
    .waitForEvent("crash", { timeout: 5_000 })
    .then(() => true)
    .catch(() => false);
  await systemLock(app);
  if (await secondCrash) {
    window = await reloadedWindow();
    capture(window);
  }
  await window.waitForURL(LOGIN_URL, { timeout: 30_000 });
  const afterSecondLock = await state(window).readUser(userId, ACTION_ADDRESS);

  const relogin = new LoginPage(window);
  await relogin.logIn();
  await relogin.waitForVault(VAULT_URL);
  await expect.poll(() => state(window).readUser(userId, ACTION_ADDRESS)).not.toBeNull();
  const afterLogin = await state(window).readUser(userId, ACTION_ADDRESS);

  // eslint-disable-next-line no-console
  console.log(
    JSON.stringify({ afterSecondLock, afterLogin }),
    "\n",
    logs.filter((l) => /timeout|Logging out|logout/i.test(l)).join("\n"),
  );

  // What the user sees: Settings shows the action, then the next sleep locks instead of logging out.
  const settingsAfterLogin = new DesktopSettings(app, window);
  await settingsAfterLogin.open();
  const shownAction = await window.locator("#timeoutAction").innerText();
  await settingsAfterLogin.close();

  const thirdReload = watchReload(window);
  await systemLock(app);
  window = await thirdReload();
  await expect(window).toHaveURL(/#\/(lock|login)/, { timeout: 30_000 });
  const routeAfterThirdLock = new URL(window.url()).hash;

  // eslint-disable-next-line no-console
  console.log(JSON.stringify({ shownAction, routeAfterThirdLock }));

  expect(afterSecondLock).toBe("logOut");
  expect(afterLogin).toBe("logOut");
});
