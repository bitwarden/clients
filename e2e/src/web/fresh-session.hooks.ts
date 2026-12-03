import { browser } from "@wdio/globals";

/**
 * Mocha root hooks: every web test gets a signed-out browser. WebdriverIO reuses one session for
 * a whole spec file, so the previous test's login would otherwise carry over. Root hooks run
 * before any suite-level `beforeEach`, so this precedes `usePlay()` tagging requests.
 */
export const mochaHooks = {
  async beforeEach() {
    await browser.reloadSession();
  },
};
