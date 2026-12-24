import { test } from "node:test";

import { logIn, VAULT_URL } from "../../../../src/extension/login.ts";
import { LOCK_SCREEN_PIN_INPUT, lockNow, setPin } from "../../../../src/extension/pin.ts";
import { useSafariExtension } from "../../../../src/safari/suite.ts";

const PIN = "1234";
const TIMEOUT_MS = 120_000;

const safari = useSafariExtension();

void test("unlocks with a PIN once it is fully typed", { timeout: TIMEOUT_MS }, async () => {
  const { extension, account } = safari;
  const { page } = extension;

  // Given a logged in user with a PIN
  await logIn(page, account);
  await setPin(page, PIN);

  // When the vault locks
  await extension.restartedBy(() => lockNow(page));
  await page.visible(LOCK_SCREEN_PIN_INPUT);

  // Then typing the PIN unlocks it, without pressing Unlock
  await page.type(LOCK_SCREEN_PIN_INPUT, PIN);
  await page.waitForUrl(VAULT_URL);
});
