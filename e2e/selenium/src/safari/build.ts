import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { BROWSER_BUILD_DIR, SAFARI_BUILD_DIR } from "../paths.ts";

const HOOK = "background-hook.js";
const BACKGROUND_PAGE = "background.html";

/**
 * Safari asks the user for access to each website when the extension holds one of these. Nothing can
 * answer the prompt in a test, and WebDriver gets no response while it is open.
 */
const PROMPTING_PERMISSIONS = ["tabs", "webNavigation", "webRequest", "webRequestBlocking"];

function promptsForAccess(permission: string): boolean {
  return PROMPTING_PERMISSIONS.includes(permission) || /^<all_urls>$|:\/\//.test(permission);
}

/** Copies the Safari MV2 build without the permissions that make Safari prompt. */
export function prepareTestBuild(): string {
  const manifestPath = join(BROWSER_BUILD_DIR, "manifest.json");
  if (!existsSync(manifestPath)) {
    throw new Error(`No extension build in ${BROWSER_BUILD_DIR}. Run npm run test:e2e:safari.`);
  }

  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  if (manifest.manifest_version !== 2) {
    throw new Error("The suite needs the MV2 Safari build. Run npm run test:e2e:safari.");
  }

  rmSync(SAFARI_BUILD_DIR, { recursive: true, force: true });
  cpSync(BROWSER_BUILD_DIR, SAFARI_BUILD_DIR, { recursive: true });

  manifest.permissions = manifest.permissions.filter((p: string) => !promptsForAccess(p));
  manifest.content_scripts = [];
  writeFileSync(join(SAFARI_BUILD_DIR, "manifest.json"), JSON.stringify(manifest, null, 2));

  cpSync(resolve(import.meta.dirname, HOOK), join(SAFARI_BUILD_DIR, HOOK));
  const backgroundPath = join(SAFARI_BUILD_DIR, BACKGROUND_PAGE);
  const background = readFileSync(backgroundPath, "utf8");
  const hooked = background.replace(/<head>/, `<head><script src="/${HOOK}"></script>`);
  if (hooked === background) {
    throw new Error(`${BACKGROUND_PAGE} has no <head> to add the hook to.`);
  }
  writeFileSync(backgroundPath, hooked);

  return SAFARI_BUILD_DIR;
}
