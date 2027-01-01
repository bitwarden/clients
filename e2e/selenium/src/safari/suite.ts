import { after, afterEach, before } from "node:test";

import { account, type Account } from "../credentials.ts";

import { prepareTestBuild } from "./build.ts";
import { startCorsProxy, type CorsProxy } from "./cors-proxy.ts";
import { SafariExtension } from "./safari-extension.ts";

export type SafariSuite = {
  readonly extension: SafariExtension;
  /** The test account, with the local proxy as its server. */
  readonly account: Account;
};

/**
 * Runs the tests of the calling file against one Safari with a fresh install of the extension, and
 * saves a screenshot of each failure. The returned properties are available inside the tests.
 */
export function useSafariExtension(): SafariSuite {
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

  return {
    get extension() {
      return extension!;
    },
    get account() {
      return { ...account(), server: proxy!.url };
    },
  };
}
