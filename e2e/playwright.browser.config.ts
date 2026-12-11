import { defineConfig } from "@playwright/test";

import { baseConfig, webVaultServer } from "./playwright.base";
import { ExtensionBrowser } from "./src/browser/fixtures";

export default defineConfig<{ extensionBrowser: ExtensionBrowser }>({
  ...baseConfig,
  testDir: "./tests/browser",
  // Logs into the web vault's server, so it must be running too.
  webServer: webVaultServer,
  // Each project needs its own extension build, so the test:browser scripts run one at a time.
  projects: [
    { name: ExtensionBrowser.Chromium, use: { extensionBrowser: ExtensionBrowser.Chromium } },
    { name: ExtensionBrowser.Firefox, use: { extensionBrowser: ExtensionBrowser.Firefox } },
  ],
});
