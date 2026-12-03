import { randomUUID } from "node:crypto";
import { resolve } from "node:path";

// tsx transpiles these files to CommonJS, so `__dirname` is what resolves here.
const E2E_DIR = resolve(__dirname, "..");

export const TEST_RESULTS_DIR = resolve(E2E_DIR, "test-results");

export const REPO_ROOT = resolve(E2E_DIR, "..");
export const DEBUG_DIR = resolve(REPO_ROOT, ".debug");

export const E2E_STATE_DIR = resolve(DEBUG_DIR, "e2e");
export const CHROME_PROFILE_DIR = resolve(E2E_STATE_DIR, "chrome-profile");

/** Set when the launcher loads the config and inherited by its workers, so a run's processes share it. */
const E2E_RUN_ID = (process.env.E2E_RUN_ID ??= randomUUID());
/** Holds the temporary Chrome profiles of this run only, so overlapping runs do not delete each other's. */
export const RUN_CHROME_PROFILES_DIR = resolve(E2E_STATE_DIR, "chrome-profiles", E2E_RUN_ID);
/** Where desktop's NativeMessagingMain writes its host manifest for the profile it is pointed at. */
export const CHROME_NATIVE_MESSAGING_HOSTS_DIR = resolve(
  CHROME_PROFILE_DIR,
  "NativeMessagingHosts",
);

/**
 * Where each browser's extension build is read from. Every browser builds into apps/browser/build,
 * so the Firefox build is moved aside (`stash:firefox-build`) before the Chrome one overwrites it.
 */
export const BROWSER_BUILD_DIR = Object.freeze({
  chrome: resolve(REPO_ROOT, "apps/browser/build"),
  firefox: resolve(E2E_STATE_DIR, "browser-build-firefox"),
} as const);
export const DESKTOP_BUILD_DIR = resolve(REPO_ROOT, "apps/desktop/build");
