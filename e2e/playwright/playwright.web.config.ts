import { defineConfig } from "@playwright/test";

import { baseConfig, webVaultServer } from "./playwright.base";
import { IS_DEV_SERVER, WEB_VAULT_URL } from "./src/server";
import { webFirefoxLaunchOptions } from "./src/web/firefox";

export default defineConfig({
  ...baseConfig,
  testDir: "./tests/web",
  use: {
    ...baseConfig.use,
    baseURL: WEB_VAULT_URL,
    ignoreHTTPSErrors: IS_DEV_SERVER,
  },
  webServer: webVaultServer,
  projects: [
    // Playwright's Chromium.
    { name: "chrome", use: { browserName: "chromium" } },
    { name: "firefox", use: { browserName: "firefox", launchOptions: webFirefoxLaunchOptions() } },
    // Playwright's WebKit, the engine of Safari, not the Safari app.
    { name: "webkit", use: { browserName: "webkit" } },
    // The installed Microsoft Edge.
    { name: "edge", use: { browserName: "chromium", channel: "msedge" } },
  ],
});
