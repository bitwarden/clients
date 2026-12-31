/**
 * Measures when `updates$` of the extension's chrome.storage services emits. The services forward
 * `chrome.storage.onChanged`, so the browser decides:
 *
 *   save ──▶ chrome.storage.set ──▶ browser ──▶ onChanged ──▶ updates$
 *                                      └─ Chromium stops here if the value is unchanged
 *
 * A probe extension records the emissions in the browser, see
 * apps/browser/src/platform/storage/storage-emission-probe.spec-util.ts.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { BrowserContext, chromium, expect, firefox, test } from "@playwright/test";
import { build } from "esbuild";

// The package index loads jest-mock-extended, which fails outside Jest.

import {
  ContractRunner,
  EmissionProfile,
  testEmissionContract,
} from "../../../../libs/storage-test-utils/src/emission-contract";
import { freePort, installTemporaryAddon } from "../../src/browser/firefox/remote-debugging";
import { patchedFirefox } from "../../src/patched-firefox";
import { REPO_ROOT } from "../../src/paths";

const HOST = "127.0.0.1";
const PROBE = join(
  REPO_ROOT,
  "apps/browser/src/platform/storage/storage-emission-probe.spec-util.ts",
);
// Skips the package index here too.
const RECORDER_ALIAS = {
  "@bitwarden/storage-test-utils": join(
    REPO_ROOT,
    "libs/storage-test-utils/src/record-emissions.ts",
  ),
};
const BUNDLE = "background.js";

const MANIFEST = { name: "Emission probe", version: "1.0", permissions: ["storage"] };
// The versions the extension ships: MV3 on Chromium, MV2 on Firefox.
const CHROMIUM_MANIFEST = {
  ...MANIFEST,
  manifest_version: 3,
  background: { service_worker: BUNDLE },
};
const FIREFOX_MANIFEST = {
  ...MANIFEST,
  manifest_version: 2,
  background: { scripts: [BUNDLE] },
  browser_specific_settings: { gecko: { id: "emission-probe@bitwarden.test" } },
};

type Report = { local: EmissionProfile; session: EmissionProfile };

/** Runs the probe in the browser `launch` starts and returns what it reports. */
async function runProbe(
  manifest: object,
  launch: (extensionDir: string, profileDir: string) => Promise<BrowserContext>,
): Promise<Report> {
  const dir = mkdtempSync(join(tmpdir(), "emission-probe-"));
  const extensionDir = join(dir, "extension");
  const profileDir = join(dir, "profile");
  mkdirSync(extensionDir);
  mkdirSync(profileDir);

  let onReport!: (report: Report) => void;
  const report = new Promise<Report>((resolve) => (onReport = resolve));
  const server = createServer(async (request, response) => {
    const body = await request.setEncoding("utf8").toArray();
    response.setHeader("Access-Control-Allow-Origin", "*").end();
    onReport(JSON.parse(body.join("")));
  });
  await new Promise<void>((resolve) => server.listen(0, HOST, resolve));
  const { port } = server.address() as AddressInfo;

  let context: BrowserContext | undefined;
  try {
    writeFileSync(join(extensionDir, "manifest.json"), JSON.stringify(manifest));
    await build({
      entryPoints: [PROBE],
      outfile: join(extensionDir, BUNDLE),
      bundle: true,
      alias: RECORDER_ALIAS,
      tsconfig: join(REPO_ROOT, "tsconfig.base.json"),
      define: { REPORT_URL: JSON.stringify(`http://${HOST}:${port}`) },
    });

    context = await launch(extensionDir, profileDir);
    return await report;
  } finally {
    await context?.close();
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

const launchChromium = (extensionDir: string, profileDir: string) =>
  chromium.launchPersistentContext(profileDir, {
    channel: "chromium",
    args: [`--disable-extensions-except=${extensionDir}`, `--load-extension=${extensionDir}`],
  });

async function launchFirefox(extensionDir: string, profileDir: string) {
  const port = await freePort();
  const { executablePath, env } = patchedFirefox();
  const context = await firefox.launchPersistentContext(profileDir, {
    executablePath,
    env: { ...process.env, ...env },
    args: [`--start-debugger-server=${port}`],
    // Lets installTemporaryAddon connect without a prompt.
    firefoxUserPrefs: {
      "devtools.debugger.remote-enabled": true,
      "devtools.chrome.enabled": true,
      "devtools.debugger.prompt-connection": false,
    },
  });

  await installTemporaryAddon(port, extensionDir);
  return context;
}

const playwrightRunner: ContractRunner = {
  test: (title, body) => test(title, body),
  knownFailure: (title, body) => test.fail(title, body),
  expectEqual: (actual, expected) => expect(actual).toEqual(expected),
};

// One probe run reports both storage areas.
let chromiumReport: Promise<Report> | undefined;
const probeChromium = () => (chromiumReport ??= runProbe(CHROMIUM_MANIFEST, launchChromium));

testEmissionContract(playwrightRunner, {
  name: "BrowserLocalStorageService on Chromium",
  record: async () => (await probeChromium()).local,
  knownFailures: ["identicalSave", "absentRemove"],
});

testEmissionContract(playwrightRunner, {
  name: "BrowserMemoryStorageService on Chromium",
  record: async () => (await probeChromium()).session,
  knownFailures: ["identicalSave", "absentRemove"],
});

testEmissionContract(playwrightRunner, {
  name: "BrowserLocalStorageService on Firefox",
  record: async () => (await runProbe(FIREFOX_MANIFEST, launchFirefox)).local,
  knownFailures: ["absentRemove"],
});
