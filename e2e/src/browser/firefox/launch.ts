import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

import { BrowserContext, firefox } from "@playwright/test";

import { BROWSER_BUILD_DIR, FIREFOX_PROFILE_DIR } from "../../paths";
import { IS_DEV_SERVER } from "../../server";

import { patchedFirefox } from "./patched-firefox";
import { freePort, installTemporaryAddon } from "./remote-debugging";

// Firefox generates a random add-on UUID only when "extensions.webextensions.uuids" has no entry
// for the add-on. Each launch writes this one into a new profile, so the popup URL is the same on
// every machine.
const EXTENSION_UUID = "6c1c8b2e-7f4a-4d2b-9a5e-0b7f3e2d1a90";

type FirefoxManifest = {
  browser_specific_settings?: { gecko?: { id?: string } };
  browser_action?: { default_popup?: string };
};

function manifest(): FirefoxManifest {
  return JSON.parse(readFileSync(join(BROWSER_BUILD_DIR, "manifest.json"), "utf8"));
}

function addonId(): string {
  const id = manifest().browser_specific_settings?.gecko?.id;

  if (id == null) {
    throw new Error("The extension build is not a Firefox build; run build:prod:firefox first.");
  }

  return id;
}

/** URL of the extension popup, which Playwright can open as a full page. */
export function firefoxPopupUrl(): string {
  const popup = manifest().browser_action?.default_popup;

  if (popup == null) {
    throw new Error("The extension manifest declares no browser action popup.");
  }

  return `moz-extension://${EXTENSION_UUID}/${popup}`;
}

/** Launches the patched Firefox with the extension installed as a temporary add-on. */
export async function launchFirefox(
  baseURL: string | undefined,
  recordVideoDir: string,
): Promise<BrowserContext> {
  rmSync(FIREFOX_PROFILE_DIR, { recursive: true, force: true });
  mkdirSync(FIREFOX_PROFILE_DIR, { recursive: true });
  const port = await freePort();
  const { executablePath, env } = patchedFirefox();

  const context = await firefox.launchPersistentContext(FIREFOX_PROFILE_DIR, {
    executablePath,
    env: { ...process.env, ...env },
    headless: true,
    // The local dev server serves a self-signed certificate.
    ignoreHTTPSErrors: IS_DEV_SERVER,
    // Lets suites that also drive the web vault use relative URLs in this context.
    baseURL,
    recordVideo: { dir: recordVideoDir },
    args: [`--start-debugger-server=${port}`],
    firefoxUserPrefs: {
      "extensions.webextensions.uuids": JSON.stringify({ [addonId()]: EXTENSION_UUID }),
      // Lets the remote debugging client connect without a prompt, to install the extension.
      "devtools.debugger.remote-enabled": true,
      "devtools.chrome.enabled": true,
      "devtools.debugger.prompt-connection": false,
    },
  });

  try {
    await installTemporaryAddon(port, BROWSER_BUILD_DIR);
  } catch (error) {
    await context.close();
    throw error;
  }

  return context;
}
