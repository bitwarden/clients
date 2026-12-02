import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

import { DESKTOP_BUILD_DIR, E2E_STATE_DIR } from "../paths";
import { IS_DEV_SERVER } from "../server";

// Keeps the suite's vault, settings and logs away from a real installation's app data.
const APPDATA_DIR = resolve(E2E_STATE_DIR, "desktop-profile");

// The service looks for Electron in the package it runs from, but the app's Electron is the
// root workspace's, so it gets the binary and the version explicitly.
const ELECTRON_DIR = dirname(require.resolve("electron/package.json"));
const ELECTRON_BINARY = join(
  ELECTRON_DIR,
  "dist",
  readFileSync(join(ELECTRON_DIR, "path.txt"), "utf8"),
);
const ELECTRON_VERSION: string = JSON.parse(
  readFileSync(join(ELECTRON_DIR, "package.json"), "utf8"),
).version;

const BASE_ENV = {
  BITWARDEN_APPDATA_DIR: APPDATA_DIR,
  BITWARDEN_IPC_SOCKET_DIR: E2E_STATE_DIR,
  NODE_ENV: "development",
};

// Unix socket paths are capped at 104 bytes on macOS; the repo's .debug dir can be deeper.
const SSH_SOCKET_DIR_PREFIX = join(tmpdir(), "bw-ssh-");
const SSH_SOCKET_NAME = "agent.sock";

/** Created by this worker, which runs one spec; the only directory cleanup may delete. */
let sshSocketDir: string | undefined;

/**
 * Environment a spec needs on top of {@link BASE_ENV}, by spec file name. The app starts with the
 * session, so the environment must be set before it, not by the spec.
 */
const DESKTOP_SPEC_ENV: Record<string, () => Record<string, string>> = {
  "biometric-unlock.e2e.ts": () => ({ USE_AUTOMATION_BIOMETRICS: "1" }),
  // The socket replaces the user's `~/.bitwarden-ssh-agent.sock`; `useSshAgent` reads it back.
  "ssh-agent.e2e.ts": () => {
    sshSocketDir = mkdtempSync(SSH_SOCKET_DIR_PREFIX);
    return { BITWARDEN_SSH_AUTH_SOCK: join(sshSocketDir, SSH_SOCKET_NAME) };
  },
};

export const DESKTOP_CAPABILITY: WebdriverIO.Capabilities = {
  browserName: "electron",
  browserVersion: ELECTRON_VERSION,
  // Chromedriver finds the app's debugging port in the user data directory it passes to the
  // app. The app moves its own to `BITWARDEN_APPDATA_DIR`, so both must be the same one.
  "goog:chromeOptions": { args: [`--user-data-dir=${APPDATA_DIR}`] },
  "wdio:electronServiceOptions": {
    appBinaryPath: ELECTRON_BINARY,
    appArgs: [
      `--app=${DESKTOP_BUILD_DIR}`,
      "--no-sandbox",
      // The main process also talks to the local dev server, and its certificate is self-signed.
      ...(IS_DEV_SERVER ? ["--ignore-certificate-errors"] : []),
    ],
  },
};

/**
 * Wipes the app data and sets the environment the app starts with: {@link BASE_ENV}, `extraEnv`,
 * and what {@link DESKTOP_SPEC_ENV} lists for `specs`. An inherited `BITWARDEN_SSH_AUTH_SOCK` is
 * dropped so the app never binds the developer's real agent socket. Call it in `beforeSession`, which runs in
 * the worker that spawns the app, whose environment the app inherits.
 */
export function prepareDesktopEnvironment(specs: string[], extraEnv: Record<string, string> = {}) {
  rmSync(APPDATA_DIR, { recursive: true, force: true });
  delete process.env.BITWARDEN_SSH_AUTH_SOCK;
  Object.assign(process.env, BASE_ENV, extraEnv);

  for (const spec of specs) {
    const specEnv = DESKTOP_SPEC_ENV[spec.split(/[\\/]/).pop()!];
    Object.assign(process.env, specEnv?.());
  }
}

export function cleanUpDesktopEnvironment() {
  if (sshSocketDir != null) {
    rmSync(sshSocketDir, { recursive: true, force: true });
    sshSocketDir = undefined;
  }
}
