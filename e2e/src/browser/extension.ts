import { readFileSync } from "node:fs";
import { join } from "node:path";

import { BROWSER_BUILD_DIR } from "../paths";

export type BrowserName = keyof typeof BROWSER_BUILD_DIR;

/** Extension page scheme of each browser. */
export const EXTENSION_SCHEME = Object.freeze({
  chrome: "chrome-extension",
  firefox: "moz-extension",
} as const satisfies Record<BrowserName, string>);

/** `browser_specific_settings.gecko.id` of the Firefox manifest (apps/browser/src/manifest.json). */
export const FIREFOX_ADDON_ID = "{446900e4-71c2-419f-a6a7-df9c091e268b}";

/**
 * Firefox serves extension pages from a per-profile UUID, not the add-on id. Pinning it through the
 * `extensions.webextensions.uuids` pref makes the popup URL known before the extension installs.
 */
export const FIREFOX_EXTENSION_UUID = FIREFOX_ADDON_ID.slice(1, -1);

/** Path of the popup page: `action` in a manifest v3 build, `browser_action` in v2. */
export function popupPath(buildDir: string): string {
  const manifest = JSON.parse(readFileSync(join(buildDir, "manifest.json"), "utf8"));
  const popup = (manifest.action ?? manifest.browser_action)?.default_popup;

  if (popup == null) {
    throw new Error("The extension manifest declares no popup.");
  }

  return popup;
}
