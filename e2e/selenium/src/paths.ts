import { resolve } from "node:path";

const SUITE_DIR = resolve(import.meta.dirname, "..");

export const REPO_ROOT = resolve(SUITE_DIR, "../..");
export const RESULTS_DIR = resolve(SUITE_DIR, "test-results");
export const CREDENTIALS_FILE = resolve(REPO_ROOT, ".debug/credentials.txt");
export const BROWSER_BUILD_DIR = resolve(REPO_ROOT, "apps/browser/build");
export const SAFARI_BUILD_DIR = resolve(REPO_ROOT, ".debug/e2e/safari-build");
export const DEV_SERVER_CERTIFICATE = resolve(REPO_ROOT, "apps/web/dev-server.local.pem");
