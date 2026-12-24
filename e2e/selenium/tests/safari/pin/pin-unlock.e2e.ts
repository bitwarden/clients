import { after, afterEach, before, test } from "node:test";

import { account } from "../../../src/credentials.ts";
import { logIn, VAULT_URL } from "../../../src/login.ts";
import { PageDriver } from "../../../src/page.ts";
import { LOCK_SCREEN_PIN_INPUT, lockNow, setPin } from "../../../src/pin.ts";
import { prepareTestBuild } from "../../../src/safari/build.ts";
import { startCorsProxy, type CorsProxy } from "../../../src/safari/cors-proxy.ts";
import { SafariExtension } from "../../../src/safari/safari-extension.ts";

const PIN = "1234";
const TIMEOUT_MS = 120_000;

let proxy: CorsProxy | undefined;
let extension: SafariExtension | undefined;

before(async () => {
  proxy = await startCorsProxy(account().server);
  extension = await SafariExtension.launch(prepareTestBuild());
});

afterEach(async (context) => {
  if ("passed" in context && !context.passed) {
    await extension?.saveScreenshot(context.name);
  }
});

after(async () => {
  await extension?.quit();
  proxy?.close();
});

void test("unlocks with a PIN once it is fully typed", { timeout: TIMEOUT_MS }, async () => {
  const page = new PageDriver(extension!.driver);

  // Given a logged in user with a PIN
  await logIn(page, { ...account(), server: proxy!.url });
  await setPin(page, PIN);

  // When the vault locks
  await extension!.restartedBy(() => lockNow(page));
  await page.visible(LOCK_SCREEN_PIN_INPUT);

  // Then typing the PIN unlocks it, without pressing Unlock
  await page.type(LOCK_SCREEN_PIN_INPUT, PIN);
  await page.waitForUrl(VAULT_URL);
});
