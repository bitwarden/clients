// TESTING ONLY - DO NOT COMMIT. Triggers AccountKeyRotationException (422) and
// AccountKeyRotationConflictException (409) on a deployed server.
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";

import { Browser, expect, Page, Response, test } from "@playwright/test";

import { account, Account } from "../../src/credentials";
import { logInToWebVault } from "../../src/login";

const ROTATE_URL = "**/key-management/rotate-user-account-keys";
const NOTIFICATIONS_URL = /\/notifications\//;
const CHANGE_PASSWORD_PATH = "/#/settings/security/password";
const BW_CLI = "/opt/homebrew/bin/bw";
const BW_DIR = "/tmp/bw-usdev-rotation";
const PASSWORD_LOG = `${BW_DIR}/passwords.log`;

function newPassword(): string {
  return `Rotation-Probe-${Date.now()}-${Math.random().toString(36).slice(2, 10)}!`;
}

async function openChangePassword(page: Page, current: string, next: string) {
  await page.goto(CHANGE_PASSWORD_PATH);
  await page.locator("#input-password-form_current-password").fill(current);
  await page.locator("#input-password-form_new-password").fill(next);
  await page.locator("#input-password-form_new-password-confirm").fill(next);

  const breaches = page.locator("#input-password-form_check-for-breaches");
  if ((await breaches.count()) > 0 && (await breaches.isChecked())) {
    await breaches.uncheck();
  }

  await page.locator("#input-password-form_rotate-user-key").check();
  await page.getByRole("dialog").getByRole("button", { name: "Yes" }).click();
  await expect(page.locator("#input-password-form_rotate-user-key")).toBeChecked();
}

function submit(page: Page) {
  return page.locator("form button[type=submit]").first().click();
}

/** Logs in a fresh context, then changes the password with key rotation and waits for success. */
async function rotateInNewContext(browser: Browser, from: Account, nextPassword: string) {
  const context = await browser.newContext({ baseURL: from.server });
  const page = await context.newPage();
  try {
    await logInToWebVault(page, from);
    await openChangePassword(page, from.password, nextPassword);
    const response = page.waitForResponse((r) => r.url().includes("rotate-user-account-keys"));
    appendFileSync(
      PASSWORD_LOG,
      `${new Date().toISOString()} changing ${from.password} -> ${nextPassword}\n`,
    );
    await submit(page);
    const result = await response;
    // The page logs out on success, so the body is gone by now; the status is enough.
    expect(result.status()).toBe(200);
    // Lets the logout finish before the next login reuses the account.
    await page.waitForURL(/#\/login/, { timeout: 60_000 });
  } finally {
    await context.close();
  }
}

/** Holds the rotation request of `page` until `release` resolves, and returns its response. */
async function holdRotation(page: Page) {
  let intercepted!: () => void;
  let release!: () => void;
  const interceptedPromise = new Promise<void>((r) => (intercepted = r));
  const releasePromise = new Promise<void>((r) => (release = r));

  await page.route(ROTATE_URL, async (route) => {
    intercepted();
    await releasePromise;
    await route.continue();
  });

  const response: Promise<Response> = page.waitForResponse(
    (r) => r.url().includes("rotate-user-account-keys"),
    { timeout: 600_000 },
  );
  return { intercepted: interceptedPromise, release, response };
}

async function report(label: string, response: Response) {
  const body = await response.text();
  // eslint-disable-next-line no-console
  console.log(`\n=== ${label}: HTTP ${response.status()}\n${body}\n`);
  return body;
}

test.describe.configure({ mode: "serial" });

test("stale folder list fails with AccountKeyRotationException (422)", async ({ page }) => {
  test.setTimeout(300_000);
  const original = account();

  // Keeps push notifications from syncing the vault while the request is held.
  await page.route(NOTIFICATIONS_URL, (route) => route.abort());
  await logInToWebVault(page, original);
  await openChangePassword(page, original.password, newPassword());

  const held = await holdRotation(page);
  await submit(page);
  await held.intercepted;

  const cliEnv = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    BITWARDENCLI_APPDATA_DIR: BW_DIR,
    BW_PASSWORD: original.password,
  };
  const session = execFileSync(BW_CLI, ["unlock", "--passwordenv", "BW_PASSWORD", "--raw"], {
    env: cliEnv,
    encoding: "utf8",
  }).trim();
  const env = { ...cliEnv, BW_SESSION: session };
  const folder = Buffer.from(JSON.stringify({ name: `rotation-race-${Date.now()}` })).toString(
    "base64",
  );
  // eslint-disable-next-line no-console
  console.log(execFileSync(BW_CLI, ["create", "folder", folder], { env, encoding: "utf8" }));

  held.release();
  const response = await held.response;
  const body = await report("Stale folder list", response);
  expect(response.status()).toBe(422);
  expect(body).toContain("All existing folders must be included in the rotation.");
});

test("stale user key fails with AccountKeyRotationConflictException (409)", async ({
  page,
  browser,
}) => {
  test.setTimeout(600_000);
  const original = account();

  await page.route(NOTIFICATIONS_URL, (route) => route.abort());
  await logInToWebVault(page, original);
  await openChangePassword(page, original.password, newPassword());

  const held = await holdRotation(page);
  await submit(page);
  await held.intercepted;

  // Changes the user key twice and ends on the original password, so the held request
  // passes the password check and reaches the user key id check.
  const intermediate = newPassword();
  await rotateInNewContext(browser, original, intermediate);
  await rotateInNewContext(browser, { ...original, password: intermediate }, original.password);

  held.release();
  const response = await held.response;
  const body = await report("Stale user key", response);
  expect(response.status()).toBe(409);
  expect(body).toContain("The user key being rotated is not the current user key.");
});

test("restore the original password", async ({ browser }) => {
  test.skip(!process.env.RESTORE_FROM, "Set RESTORE_FROM to the current password.");
  test.setTimeout(300_000);
  const original = account();
  await rotateInNewContext(
    browser,
    { ...original, password: process.env.RESTORE_FROM! },
    original.password,
  );
});
