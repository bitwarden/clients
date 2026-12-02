import { mkdirSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

import { TEST_RESULTS_DIR } from "../paths";

const TESTS_DIR = resolve(__dirname, "../../tests");
const MAX_SLUG_LENGTH = 120;

/** Console of each instance, by the name it has in the multiremote session. */
const consoleLogs = new Map<string, string[]>();

function slugify(text: string): string {
  return text
    .replace(/[^a-z0-9]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_SLUG_LENGTH);
}

function drivers(): Map<string, WebdriverIO.Browser> {
  const multiremote = browser as unknown as WebdriverIO.MultiRemoteBrowser;
  return new Map(multiremote.instances.map((name) => [name, multiremote.getInstance(name)]));
}

/** Records the page's console, which WebDriver otherwise only exposes live, through BiDi. */
async function captureConsole(driver: WebdriverIO.Browser) {
  if (driver.isBidi) {
    await driver.sessionSubscribe({ events: ["log.entryAdded"] });
  }
}

/**
 * Keeps each instance's screenshot, page source and console under `test-results/<spec>/<title>/`.
 * An instance that cannot be captured, such as one whose window closed, leaves a
 * `capture-error.txt` instead of keeping the others from being captured.
 */
async function saveFailureArtifacts(file: string, title: string) {
  const spec = relative(TESTS_DIR, file).replace(/\.e2e\.ts$/, "");
  const directory = join(TEST_RESULTS_DIR, spec, slugify(title));
  mkdirSync(directory, { recursive: true });

  for (const [name, driver] of drivers()) {
    const prefix = `${name}-`;
    try {
      await driver.saveScreenshot(join(directory, `${prefix}screenshot.png`));
      writeFileSync(join(directory, `${prefix}page.html`), await driver.getPageSource());
    } catch (error) {
      writeFileSync(join(directory, `${prefix}capture-error.txt`), String(error));
    }
    writeFileSync(join(directory, `${prefix}console.log`), consoleLogs.get(name)?.join("\n") ?? "");
  }
}

/**
 * Multiremote sessions get no trace from the devtools service, so a failing test keeps a
 * screenshot, page source and console per instance instead.
 */
export const failureArtifactHooks: Pick<
  WebdriverIO.MultiremoteConfig,
  "before" | "onReload" | "beforeTest" | "afterTest"
> = {
  async before() {
    for (const [name, driver] of drivers()) {
      const lines: string[] = [];
      consoleLogs.set(name, lines);
      driver.on("log.entryAdded", (entry) => {
        lines.push(`[${entry.level}] ${entry.text ?? ""}`);
      });
      await captureConsole(driver);
    }
  },

  // A reloaded session is a new BiDi connection, which has to subscribe again.
  async onReload(_oldSessionId, newSessionId) {
    for (const driver of drivers().values()) {
      if (driver.sessionId === newSessionId) {
        await captureConsole(driver);
      }
    }
  },

  beforeTest() {
    for (const lines of consoleLogs.values()) {
      lines.length = 0;
    }
  },

  async afterTest(test, _context, { passed }) {
    if (!passed) {
      await saveFailureArtifacts(test.file, test.title);
    }
  },
};
