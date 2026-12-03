import { availableParallelism } from "node:os";

import { removeChromeProfiles } from "./src/capabilities";
import { failureArtifactHooks } from "./src/failure-artifacts";
import { startWebVaultServer, stopWebVaultServer } from "./src/web-server";

const CI = !!process.env.CI;

/**
 * Settings every client suite shares. A client suite adds its own `capabilities`, and whatever it
 * needs to get a build of that client running.
 */
export const baseConfig: Omit<WebdriverIO.Config, "capabilities"> = {
  runner: "local",
  maxInstances: Math.max(1, Math.floor(availableParallelism() / 2)),
  bail: 0,
  specFileRetries: CI ? 1 : 0,
  waitforTimeout: 15_000,
  logLevel: "warn",
  framework: "mocha",
  reporters: ["spec"],
  mochaOpts: { ui: "bdd", timeout: 120_000, forbidOnly: CI },

  ...failureArtifactHooks,

  onPrepare: startWebVaultServer,
  onComplete: () => {
    stopWebVaultServer();
    removeChromeProfiles();
  },
};
