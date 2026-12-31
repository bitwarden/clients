/**
 * Background script of the probe extension. Records the emissions of the extension's
 * chrome.storage services and posts them to
 * e2e/playwright/tests/storage/chrome-storage-emissions.e2e.ts.
 */
import { ConsoleLogService } from "@bitwarden/common/platform/services/console-log.service";
import { recordEmissions } from "@bitwarden/storage-test-utils";

import BrowserLocalStorageService from "../services/browser-local-storage.service";
import BrowserMemoryStorageService from "../services/browser-memory-storage.service";

/** Replaced by the bundler with the address of the test's server. */
declare const REPORT_URL: string;

// onChanged arrives from the browser process, with no signal that none will come.
const SETTLE_MS = 200;
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, SETTLE_MS));

async function probe() {
  try {
    return {
      local: await recordEmissions(
        new BrowserLocalStorageService(new ConsoleLogService(false)),
        settle,
      ),
      session: await recordEmissions(new BrowserMemoryStorageService(), settle),
    };
  } catch (error) {
    return { error: String(error) };
  }
}

void probe().then((report) => fetch(REPORT_URL, { method: "POST", body: JSON.stringify(report) }));
