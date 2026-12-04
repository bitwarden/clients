import { expect, Page } from "@playwright/test";

import { enableFlags, FeatureFlag, flagValue } from "./feature-flags";

/**
 * The long-lived SDK client keeps one SDK client per user for the life of the process.
 *
 * The SDK service reads its flag once per user, the first time it needs that user's client, and
 * keeps the value until the process restarts. Turned on after that read, the flag only takes
 * effect on the next reload. So web and desktop turn it on from the login page, before the user
 * logs in: with no user logged in, nothing has read it yet. The desktop suite starts every test
 * with empty app data, so desktop's login page has no logged in user either.
 *
 * The override lives in the client's disk state, so it survives the reloads web does on logout
 * and desktop does on lock and logout. Each reloaded process reads it again.
 *
 * The browser extension is not covered: its popup and background each run their own SDK service,
 * so they would not share one long-lived client.
 */

const LOGIN_EMAIL_INPUT = "login-email-input";
const STARTUP_TIMEOUT_MS = 60_000;

/** Turns the long-lived SDK client on in the client `page` belongs to. Call before logging in. */
export async function enableLongLivedClient(page: Page) {
  // The login page renders once the client has started, automation driver included.
  await expect(page.getByTestId(LOGIN_EMAIL_INPUT)).toBeVisible({ timeout: STARTUP_TIMEOUT_MS });
  await enableFlags(page, [FeatureFlag.LongLivedSdkClient]);
  await expectLongLivedClient(page);
}

/** Asserts the client `page` belongs to sees the long-lived SDK client flag on. */
export async function expectLongLivedClient(page: Page) {
  await expect
    .poll(() => flagValue(page, FeatureFlag.LongLivedSdkClient), {
      message: "The long-lived SDK client flag is not on",
    })
    .toBe(true);
}
