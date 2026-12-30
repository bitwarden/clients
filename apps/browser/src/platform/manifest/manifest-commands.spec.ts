import { readFileSync } from "fs";
import { join } from "path";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { transform } = require("../../../webpack/manifest");

/**
 * Chromium browsers allow at most four commands with a `suggested_key`
 * (https://developer.chrome.com/docs/extensions/reference/api/commands), so every Chromium build
 * of each manifest must stay within the limit.
 */
const CHROMIUM_SUGGESTED_KEY_LIMIT = 4;

describe("manifest commands", () => {
  const manifests = ["manifest.json", "manifest.v3.json"];
  const chromiumBrowsers = ["chrome", "edge", "opera"];

  const commandsFor = (manifest: string, browser: string) => {
    const template = readFileSync(join(__dirname, "../..", manifest));
    return JSON.parse(transform(browser)(template)).commands as Record<
      string,
      { suggested_key?: { default: string } }
    >;
  };

  describe.each(manifests)("%s", (manifest) => {
    it.each(chromiumBrowsers)(
      `suggests at most ${CHROMIUM_SUGGESTED_KEY_LIMIT} shortcuts for %s`,
      (browser) => {
        const suggested = Object.values(commandsFor(manifest, browser)).filter(
          (command) => command.suggested_key,
        );

        expect(suggested.length).toBeLessThanOrEqual(CHROMIUM_SUGGESTED_KEY_LIMIT);
      },
    );

    it.each(["chrome", "edge", "firefox", "safari"])(
      "suggests Alt+Shift+L to autofill the previous login for %s",
      (browser) => {
        expect(commandsFor(manifest, browser).autofill_login_previous.suggested_key).toEqual({
          default: "Alt+Shift+L",
        });
      },
    );

    it("leaves the previous login command unbound for opera, which is at the limit", () => {
      const command = commandsFor(manifest, "opera").autofill_login_previous;

      expect(command).toBeDefined();
      expect(command.suggested_key).toBeUndefined();
    });
  });
});
