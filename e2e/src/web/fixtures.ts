import { browser } from "@wdio/globals";

/**
 * Gives every test a signed-out browser. WebdriverIO
 * reuses one session for a whole spec file, so the previous test's login would otherwise carry over.
 * Register it before any other `use*` fixture that touches the browser.
 */
export function useFreshSession() {
  beforeEach(async () => {
    await browser.reloadSession();
  });
}
