import { existsSync } from "node:fs";

import { firefox, LaunchOptions } from "@playwright/test";

import { patchedFirefox } from "../browser/firefox/patched-firefox";

/**
 * Launch options of the web suite's `firefox` project. On macOS, Playwright's Firefox stops at
 * start with "Could not find profile folder", so the project launches the copy of the browser
 * suite, which keeps its app data in its own folder. Other platforms launch Playwright's Firefox.
 *
 * Every project reads its options when the config loads. Without Playwright's Firefox, the
 * project gets no options, and only a run of the project fails, with Playwright's install hint.
 */
export function webFirefoxLaunchOptions(): LaunchOptions {
  if (process.platform !== "darwin" || !existsSync(firefox.executablePath())) {
    return {};
  }

  const { executablePath, env } = patchedFirefox();
  return { executablePath, env: { ...process.env, ...env } };
}
