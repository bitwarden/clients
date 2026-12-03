import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";

import { browser } from "@wdio/globals";

import { FIREFOX_ADDON_ID, FIREFOX_EXTENSION_UUID } from "./browser/extension";
import { RUN_CHROME_PROFILES_DIR } from "./paths";
import { IS_DEV_SERVER } from "./server";

const USER_DATA_DIR_ARG = "--user-data-dir=";

/**
 * Chrome opts into BiDi, which installs the extension (`webExtensionInstall`).
 * Chrome's `--load-extension` is not an option: chromedriver blocks it.
 */
export function chromeCapabilities(profileDir?: string): WebdriverIO.Capabilities {
  return {
    browserName: "chrome",
    webSocketUrl: true,
    acceptInsecureCerts: IS_DEV_SERVER,
    // Headed: under headless the MV3 service worker keeps restarting, leaving the popup on its spinner.
    "goog:chromeOptions": {
      args: [
        "--enable-unsafe-extension-debugging",
        "--remote-debugging-pipe",
        ...(profileDir == null ? [] : [`${USER_DATA_DIR_ARG}${profileDir}`]),
      ],
    },
  };
}

/** Chrome needs a profile folder of its own: processes sharing one fail to start. */
export function createChromeProfile(): string {
  mkdirSync(RUN_CHROME_PROFILES_DIR, { recursive: true });
  return mkdtempSync(join(RUN_CHROME_PROFILES_DIR, "profile-"));
}

export function removeChromeProfiles() {
  rmSync(RUN_CHROME_PROFILES_DIR, { recursive: true, force: true });
}

/** The profile folder a Chrome session was asked to start on. */
export function chromeProfileOf(capabilities: WebdriverIO.Capabilities): string | undefined {
  return capabilities["goog:chromeOptions"]?.args
    ?.find((arg) => arg.startsWith(USER_DATA_DIR_ARG))
    ?.slice(USER_DATA_DIR_ARG.length);
}

/**
 * Points the session's first Chrome at a new profile folder. Call it from `beforeSession`, which
 * runs in each worker before its session starts, and is given the capabilities the session uses.
 */
export function giveChromeOwnProfile(capabilities: WebdriverIO.Capabilities) {
  if (capabilities.browserName?.toLowerCase() === "chrome") {
    Object.assign(capabilities, chromeCapabilities(createChromeProfile()));
  }
}

export const CHROME_CAPABILITY = chromeCapabilities();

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
