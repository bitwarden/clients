import { browser } from "@wdio/globals";

import { FIREFOX_ADDON_ID, FIREFOX_EXTENSION_UUID } from "./browser/extension";
import { CHROME_PROFILE_DIR } from "./paths";
import { IS_DEV_SERVER } from "./server";

/**
 * Chrome opts into BiDi, which installs the extension (`webExtensionInstall`).
 * Chrome's `--load-extension` is not an option: chromedriver blocks it.
 */
export const CHROME_CAPABILITY: WebdriverIO.Capabilities = {
  browserName: "chrome",
  webSocketUrl: true,
  acceptInsecureCerts: IS_DEV_SERVER,
  // Headed: under headless the MV3 service worker keeps restarting, leaving the popup on its spinner.
  "goog:chromeOptions": {
    args: [
      "--enable-unsafe-extension-debugging",
      "--remote-debugging-pipe",
      // The profile is wiped between tests (see useExtension). Desktop writes its native
      // messaging manifest into it, which is why the path is fixed.
      `--user-data-dir=${CHROME_PROFILE_DIR}`,
    ],
  },
};

export const FIREFOX_CAPABILITY: WebdriverIO.Capabilities = {
  browserName: "firefox",
  webSocketUrl: true,
  acceptInsecureCerts: IS_DEV_SERVER,
  // Recent Firefox refuses to navigate to a moz-extension page, the popup, without it.
  // The option is passed on to geckodriver as `--allow-system-access`, which its types lack.
  "wdio:geckodriverOptions": { allowSystemAccess: true } as WebdriverIO.GeckodriverOptions,
  "moz:firefoxOptions": {
    prefs: {
      // Local Network Access holds the extension's requests to a local server on a permission prompt.
      "network.lna.enabled": false,
      "network.lna.blocking": false,
      "extensions.webextensions.uuids": JSON.stringify({
        [FIREFOX_ADDON_ID]: FIREFOX_EXTENSION_UUID,
      }),
    },
  },
};

/** Skips the running suite or test unless the session runs Chrome. Call from a `before` hook. */
export function skipUnlessChrome(context: Mocha.Context) {
  if (browser.capabilities.browserName?.toLowerCase() !== "chrome") {
    context.skip();
  }
}
