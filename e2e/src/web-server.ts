import { ChildProcess, spawn } from "node:child_process";
import { get } from "node:https";

import { REPO_ROOT } from "./paths";
import { IS_DEV_SERVER, WEB_VAULT_URL } from "./server";

const SERVE_COMMAND = "npm run build:bit:watch --workspace @bitwarden/web-vault";
const BUILD_TIMEOUT_MS = 600_000;
const POLL_INTERVAL_MS = 2_000;
const CI = !!process.env.CI;

let server: ChildProcess | undefined;

/** Whether something answers at the vault URL. The dev server's certificate is self-signed. */
function isServing(): Promise<boolean> {
  return new Promise((resolve) => {
    get(WEB_VAULT_URL, { rejectUnauthorized: false, timeout: POLL_INTERVAL_MS }, (response) => {
      response.resume();
      resolve(true);
    })
      .on("timeout", function () {
        this.destroy();
      })
      .on("error", () => resolve(false));
  });
}

/**
 * Builds and serves the web vault for suites that drive it, unless one is deployed. Outside CI, a
 * server already running is reused.
 */
export async function startWebVaultServer() {
  if (!IS_DEV_SERVER || (!CI && (await isServing()))) {
    return;
  }

  const child = spawn(SERVE_COMMAND, {
    cwd: REPO_ROOT,
    shell: true,
    detached: true,
    // WebdriverIO sets NODE_ENV to "test", which is not a webpack mode.
    env: { ...process.env, NODE_ENV: "development" },
    stdio: ["ignore", "ignore", "inherit"],
  });
  server = child;

  const deadline = Date.now() + BUILD_TIMEOUT_MS;
  while (!(await isServing())) {
    if (child.exitCode != null) {
      throw new Error(`The web vault server exited with code ${child.exitCode}.`);
    }
    if (Date.now() > deadline) {
      throw new Error(`The web vault did not serve ${WEB_VAULT_URL} within ${BUILD_TIMEOUT_MS}ms.`);
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
}

/** Stops the server `startWebVaultServer` started, with the processes it spawned. */
export function stopWebVaultServer() {
  if (server?.pid != null) {
    // A negative pid signals the whole group, which the shell and webpack run in.
    process.kill(-server.pid, "SIGTERM");
  }
  server = undefined;
}
