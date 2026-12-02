import { startWebVaultServer, stopWebVaultServer } from "./src/web-server";

const CI = !!process.env.CI;

/**
 * Records a trace of each test and keeps it only when the test fails. Cast because
 * `@wdio/electron-service` narrows the global `ServiceOption.mode` to `"native" | "browser"`.
 */
export const TRACE_SERVICE = [
  "devtools",
  { mode: "trace", traceGranularity: "test", tracePolicy: "retain-on-failure" },
] as unknown as [string, WebdriverIO.ServiceOption];

/**
 * Settings every client suite shares. A client suite adds its own `capabilities`, and whatever it
 * needs to get a build of that client running.
 */
export const baseConfig: Omit<WebdriverIO.Config, "capabilities"> = {
  runner: "local",
  // A logged-in vault is shared, mutable state; a retried login is fine, a parallel one is not.
  maxInstances: 1,
  bail: 0,
  specFileRetries: CI ? 1 : 0,
  waitforTimeout: 15_000,
  logLevel: "warn",
  framework: "mocha",
  reporters: ["spec"],
  services: [TRACE_SERVICE],
  mochaOpts: { ui: "bdd", timeout: 120_000, forbidOnly: CI },

  onPrepare: startWebVaultServer,
  onComplete: stopWebVaultServer,
};
