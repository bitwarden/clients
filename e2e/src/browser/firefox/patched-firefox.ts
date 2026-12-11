import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative } from "node:path";

import { firefox } from "@playwright/test";

import { PATCHED_FIREFOX_DIR } from "../../paths";

const OMNI_JA = "omni.ja";
const JUGGLER_FRAME_CHILD = "chrome/juggler/content/content/JugglerFrameChild.jsm";
// Juggler does not attach to extension pages, so Playwright cannot drive the popup.
const EXTENSION_PAGE_SKIP =
  "    if (this.document.documentURI.startsWith('moz-extension://'))\n      return;\n";
const PATCHED_MARKER = ".patched";
const APPLICATION_INI = "application.ini";
const APP_SECTION = "[App]";
// Not "Firefox", the folder that macOS protects for the installed Firefox.
const APP_DATA_FOLDER = "PlaywrightFirefox";
// unzip exits with 1 on warnings, e.g. the leading bytes of Firefox's optimized jar.
const UNZIP_WARNING = 1;

function run(command: string, args: string[], cwd: string, allowedStatus = 0) {
  const result = spawnSync(command, args, { cwd, stdio: ["ignore", "ignore", "pipe"] });
  if (result.error != null) {
    throw new Error(`${command} failed to start: ${result.error.message}`);
  }
  if (result.status !== 0 && result.status !== allowedStatus) {
    throw new Error(`${command} exited with ${result.status}: ${result.stderr.toString()}`);
  }
}

/** Removes the extension page skip from Juggler inside `omniJa`, repacking the archive. */
function patchOmniJa(omniJa: string) {
  const workDir = mkdtempSync(join(tmpdir(), "e2e-omni-"));

  try {
    const tree = join(workDir, "tree");
    run("unzip", ["-q", omniJa, "-d", tree], workDir, UNZIP_WARNING);

    const frameChild = join(tree, JUGGLER_FRAME_CHILD);
    const source = readFileSync(frameChild, "utf8");
    if (!source.includes(EXTENSION_PAGE_SKIP)) {
      throw new Error(
        `${JUGGLER_FRAME_CHILD} no longer has the moz-extension:// skip; update the patch for this Playwright version.`,
      );
    }
    writeFileSync(frameChild, source.replace(EXTENSION_PAGE_SKIP, ""));

    const repacked = join(workDir, OMNI_JA);
    run("zip", ["-q", "-r", "-X", "-D", repacked, "."], tree);
    cpSync(repacked, omniJa);
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

/**
 * Where a Firefox install keeps its files, relative to its executable:
 * Linux: <install>/firefox, with omni.ja next to it.
 * macOS: <install>/Nightly.app/Contents/MacOS/firefox, with omni.ja in Contents/Resources.
 */
function layout(executable: string): { installDir: string; resourcesDir: string } {
  switch (process.platform) {
    case "linux":
      return { installDir: dirname(executable), resourcesDir: dirname(executable) };
    case "darwin": {
      const contentsDir = dirname(dirname(executable));
      return {
        installDir: dirname(dirname(contentsDir)),
        resourcesDir: join(contentsDir, "Resources"),
      };
    }
    default:
      throw new Error(`The firefox project does not support ${process.platform}.`);
  }
}

/**
 * macOS stops the build at start with "Could not find profile folder": it denies other apps
 * access to ~/Library/Application Support/Firefox. A `Profile` name moves the app data of the
 * copy to its own folder. Firefox reads this application.ini only from XUL_APP_FILE.
 */
function writeApplicationIni(resourcesDir: string): string {
  const source = readFileSync(join(resourcesDir, APPLICATION_INI), "utf8");
  if (!source.includes(APP_SECTION)) {
    throw new Error(`${APPLICATION_INI} has no ${APP_SECTION} section.`);
  }

  const path = join(resourcesDir, "browser", APPLICATION_INI);
  writeFileSync(path, source.replace(APP_SECTION, `${APP_SECTION}\nProfile=${APP_DATA_FOLDER}`));
  return path;
}

export type PatchedFirefox = {
  executablePath: string;
  /** Environment variables the copy needs at launch. */
  env: Record<string, string>;
};

/**
 * A copy of Playwright's Firefox whose Juggler attaches to extension pages. The copy is made once
 * per browser revision; Playwright's own install stays unchanged.
 */
export function patchedFirefox(): PatchedFirefox {
  const executable = firefox.executablePath();
  const { installDir, resourcesDir } = layout(executable);
  // e.g. ~/.cache/ms-playwright/firefox-1555/firefox
  const revision = basename(dirname(installDir));
  // Per platform: the Docker container and its macOS host share .debug.
  const patchedDir = join(PATCHED_FIREFOX_DIR, `${revision}-${process.platform}`);
  const patchedResourcesDir = join(patchedDir, relative(installDir, resourcesDir));
  const patchedApplicationIni = join(patchedResourcesDir, "browser", APPLICATION_INI);

  const patched: PatchedFirefox = {
    executablePath: join(patchedDir, relative(installDir, executable)),
    env: process.platform === "darwin" ? { XUL_APP_FILE: patchedApplicationIni } : {},
  };

  if (existsSync(join(patchedDir, PATCHED_MARKER))) {
    return patched;
  }

  rmSync(patchedDir, { recursive: true, force: true });
  cpSync(installDir, patchedDir, { recursive: true, verbatimSymlinks: true });
  patchOmniJa(join(patchedResourcesDir, OMNI_JA));
  if (process.platform === "darwin") {
    writeApplicationIni(patchedResourcesDir);
  }
  writeFileSync(join(patchedDir, PATCHED_MARKER), "");

  return patched;
}
