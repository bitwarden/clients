import { defineConfig } from "@playwright/test";

import { baseConfig, webVaultServer } from "./playwright.base";

/**
 * Times extension Open and Unlock against large seeded vaults. Kept out of the browser suite:
 * it needs its own accounts (see e2e/README.md) and runs for many minutes.
 */
export default defineConfig({
  ...baseConfig,
  testDir: "./tests/perf",
  retries: 0,
  // Video and trace record the observer page, which shares the popup's renderer and would skew it.
  use: { ...baseConfig.use, trace: "off", video: "off" },
  webServer: webVaultServer,
});
