import { defineConfig } from "@playwright/test";

/**
 * Browser storage behavior. Needs no server, account or client build, so it does not extend
 * `baseConfig`, which reads credentials.
 */
export default defineConfig({
  testDir: "./tests/storage",
  testMatch: "**/*.e2e.ts",
  outputDir: "test-results",
  forbidOnly: !!process.env.CI,
  // Tests patch one shared copy of Firefox, see patchedFirefox.
  workers: 1,
  timeout: 60_000,
  reporter: [["list"]],
});
