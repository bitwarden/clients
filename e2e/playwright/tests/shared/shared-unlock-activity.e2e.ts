import { BrowserContext, errors, Page } from "@playwright/test";

import { hasCapability } from "../../src/automation-driver";
import { lockNow } from "../../src/browser/account-switcher";
import { checkExtensionTimeout, Extension, lockExtension } from "../../src/browser/extension";
import { expect, reopenPopup, test } from "../../src/browser/fixtures";
import { account } from "../../src/credentials";
import { FeatureFlag } from "../../src/feature-flags";
import { LOCK_URL } from "../../src/lock-screen";
import {
  getLastActivityForUser,
  emitSystemEvent,
  setLastActivityForUser,
  setVaultTimeout,
  SystemEvent,
} from "../../src/session-timeout";
import { logInToExtension, logInToWeb, SYNC_TIMEOUT_MS } from "../../src/shared/clients";

/**
 * The web vault and the extension each run a session timeout against the account's last activity.
 * Shared unlock carries that activity between them, so a client the user is not looking at does not
 * time the session out while the user is active in the other, and locks it there too.
 *
 *   web vault ──activity──► extension (no desktop app: nothing suppresses its session timeout)
 *             ◄──activity──
 *
 * Extension views are closed while its session timeout runs: an open popup counts as activity.
 */

const FLAGS = [FeatureFlag.SharedUnlock, FeatureFlag.ContentScriptIpc];

const MINUTE_MS = 60_000;
// Past a 1 minute session timeout, with SYNC_TIMEOUT_MS to spare.
const ACTIVE_MS = MINUTE_MS + SYNC_TIMEOUT_MS;
// How often the user "works" in the web vault while active there.
const ACTIVE_INTERVAL_MS = 10_000;

// CI drives the deployed usdev web vault, which may predate the activity capability.
const NO_WEB_ACTIVITY = "The web vault under test has no activity automation capability.";

/** Skips the test unless `web` can read and set activity. */
async function requireWebActivity(web: Page) {
  test.skip(!(await hasCapability(web, "activity")), NO_WEB_ACTIVITY);
}

/** Logs in to the extension and sets its session timeout. */
async function startExtension(
  context: BrowserContext,
  popup: Page,
  timeoutMinutes: number,
): Promise<Extension> {
  const extension = await logInToExtension(context, popup, FLAGS);
  await setVaultTimeout(extension.popup, account().email, timeoutMinutes);

  return extension;
}

// The lock screen, or the login page an account that cannot lock is logged out to.
const TIMED_OUT_URL = new RegExp(`${LOCK_URL.source}|#\\/login`);

/** Whether the session in `web` times out, to the lock screen or the login page, within `ms`. */
function locksWithin(web: Page, ms: number): Promise<boolean> {
  return web.waitForURL(TIMED_OUT_URL, { timeout: ms }).then(
    () => true,
    (error: unknown) => {
      if (error instanceof errors.TimeoutError) {
        return false;
      }

      throw error;
    },
  );
}

test.describe("shared unlock carries activity between web vault and extension", () => {
  test.setTimeout(420_000);

  test("unlocking from the web vault does not time out an idle extension account", async ({
    context,
    popup,
  }) => {
    const timeoutMinutes = 5;
    let extension = await startExtension(context, popup, timeoutMinutes);
    extension = await lockExtension(context, extension, () => lockNow(extension.popup));

    // Idle in the extension for longer than its session timeout.
    await setLastActivityForUser(
      extension.popup,
      account().email,
      Date.now() - (timeoutMinutes + 1) * MINUTE_MS,
    );
    await extension.popup.close();

    const web = await logInToWeb(context, FLAGS);
    await checkExtensionTimeout(context);

    expect(
      await locksWithin(web, SYNC_TIMEOUT_MS),
      "The extension timed out the account the web vault just unlocked, and locked the web vault",
    ).toBe(false);
  });

  test("activity in the web vault keeps the extension from timing out", async ({
    context,
    popup,
  }) => {
    const extension = await startExtension(context, popup, 1);
    const web = await logInToWeb(context, FLAGS);
    await requireWebActivity(web);
    await extension.popup.close();

    // The user keeps working in the web vault for longer than the extension's session timeout.
    const locked = locksWithin(web, ACTIVE_MS);
    const deadline = Date.now() + ACTIVE_MS;
    while (Date.now() < deadline && !LOCK_URL.test(web.url())) {
      await setLastActivityForUser(web, account().email, Date.now()).catch((): void => undefined);
      await checkExtensionTimeout(context).catch((): void => undefined);
      await web.waitForTimeout(ACTIVE_INTERVAL_MS);
    }

    expect(await locked, "The extension timed out while the user was active in the web vault").toBe(
      false,
    );
  });

  test("activity in the extension gets synchronized to the web vault", async ({
    context,
    popup,
  }) => {
    const extension = await startExtension(context, popup, 1);
    const web = await logInToWeb(context, FLAGS);
    await requireWebActivity(web);
    await setLastActivityForUser(web, account().email, Date.now() - 2 * MINUTE_MS);

    const activeAt = Date.now();
    await setLastActivityForUser(extension.popup, account().email, activeAt);

    await expect
      .poll(() => getLastActivityForUser(web, account().email), {
        timeout: SYNC_TIMEOUT_MS,
        message: "The web vault never received the extension's activity",
      })
      .toBeGreaterThanOrEqual(activeAt);
  });

  test("control: idle in both clients, the extension times out and locks the web vault", async ({
    context,
    popup,
  }) => {
    const extension = await startExtension(context, popup, 1);
    const web = await logInToWeb(context, FLAGS);
    await requireWebActivity(web);

    const idleSince = Date.now() - 2 * MINUTE_MS;
    await setLastActivityForUser(web, account().email, idleSince);
    await setLastActivityForUser(extension.popup, account().email, idleSince);
    await extension.popup.close();
    await checkExtensionTimeout(context);

    expect(await locksWithin(web, SYNC_TIMEOUT_MS), "The session never timed out").toBe(true);

    // The extension is locked too.
    const reopened = await reopenPopup(context, extension.url);
    await reopened.waitForURL(LOCK_URL);
  });

  test("a system lock locks the extension and the web vault", async ({ context, popup }) => {
    const extension = await logInToExtension(context, popup, FLAGS);
    await setVaultTimeout(extension.popup, account().email, "onLocked");
    const web = await logInToWeb(context, FLAGS);

    // Locking restarts the extension and reopens the popup on the lock screen.
    await lockExtension(context, extension, () =>
      emitSystemEvent(extension.popup, SystemEvent.Lock),
    );
    await web.waitForURL(LOCK_URL, { timeout: SYNC_TIMEOUT_MS });
  });
});
