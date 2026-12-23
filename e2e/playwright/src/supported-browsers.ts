import { PlaywrightWorkerOptions, test } from "@playwright/test";

type BrowserName = PlaywrightWorkerOptions["browserName"];

/**
 * Skips the tests of the calling file or `describe` block in every browser engine but `supported`.
 * Chrome and Edge both run on the "chromium" engine.
 *
 * Reads Playwright's `browserName`, which the web suite launches. The extension suite selects its
 * browser with the `extensionBrowser` option instead.
 */
export function skipUnlessBrowser(supported: BrowserName, reason: string): void {
  test.skip(({ browserName }) => browserName !== supported, reason);
}
