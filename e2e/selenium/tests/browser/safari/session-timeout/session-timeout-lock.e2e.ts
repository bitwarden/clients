import { test } from "node:test";

import {
  LOCK_SCREEN_MASTER_PASSWORD_INPUT,
  LOCK_SCREEN_URL,
} from "../../../../src/extension/lock.ts";
import { logIn } from "../../../../src/extension/login.ts";
import { setImmediateSessionTimeout } from "../../../../src/extension/session-timeout.ts";
import { useSafariExtension } from "../../../../src/safari/suite.ts";

const TIMEOUT_MS = 180_000;
// Up to 10 seconds of inactivity and 10 seconds between two checks, with a margin for Safari
// delaying timers in the background page.
const LOCK_TIMEOUT_MS = 60_000;

const safari = useSafariExtension();

void test("locks the vault after the session timeout", { timeout: TIMEOUT_MS }, async () => {
  const { extension, account } = safari;
  const { page } = extension;

  // Given a logged in user with an immediate session timeout
  await logIn(page, account);

  await extension.restartedBy(async () => {
    await setImmediateSessionTimeout(page);

    // When there is no activity, then the vault locks
    await page.waitForUrl(LOCK_SCREEN_URL, LOCK_TIMEOUT_MS);
  });

  // And the restarted extension asks for the master password
  await page.visible(LOCK_SCREEN_MASTER_PASSWORD_INPUT);
});
