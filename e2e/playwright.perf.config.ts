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
  // The tests run for many minutes, so a stuck action fails on its own timeout, not the test's.
  use: { ...baseConfig.use, trace: "off", video: "off", actionTimeout: 60_000 },
  webServer: webVaultServer,
});
