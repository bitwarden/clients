import { BrowserContext, Page } from "@playwright/test";

import { AccountSecurityPage } from "../../src/browser/account-security";
import { lockAndReopen } from "../../src/browser/account-switcher";
import { expect, popupUrl, reopenPopup, test } from "../../src/browser/fixtures";
import {
  PERF_RUNS,
  ProbeResult,
  report,
  stopServiceWorker,
  workerMeasures,
} from "../../src/browser/performance";
import { ToolbarPopup } from "../../src/browser/toolbar-popup";
import { account } from "../../src/credentials";
import { LockScreen } from "../../src/lock-screen";
import { LoginPage } from "../../src/login";
import { EXTENSION_VAULT_URL, openExtensionVault } from "../../src/shared/clients";

const PIN = "1234";
// Not measured: the first open after login still runs post-login work.
const WARM_UP_RUNS = 2;
// Spaces the opens out, so one run's teardown does not overlap the next one's start.
const SETTLE_MS = 2_000;
const PERF_TIMEOUT_MS = 45 * 60_000;

type Run = { probe: ProbeResult; workerMeasures?: [string, number, number][] };

function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
}

function longestTask(probe: ProbeResult, from: number): number {
  return Math.max(0, ...probe.longTasks.filter(([start]) => start >= from).map(([, d]) => d));
}

async function logIn(popup: Page) {
  const login = new LoginPage(popup);
  await login.logIn();
  await login.waitForVault(EXTENSION_VAULT_URL);
}

/** Open time per run: the open request to Vault Render Complete. */
function openMetrics(runs: Run[]): Record<string, number[]> {
  return {
    ready: runs.map(({ probe }) => probe.readyAt! - probe.openAt),
    window: runs.map(({ probe }) => -probe.openAt),
    page: runs.map(({ probe }) => probe.readyAt!),
    list: runs.map(({ probe }) => probe.listAt!),
    focus: runs.map(({ probe }) => probe.focusAt!),
    longestTask: runs.map(({ probe }) => longestTask(probe, 0)),
  };
}

/** Unlock time per run: submission to Vault Render Complete. */
function unlockMetrics(runs: Run[]): Record<string, number[]> {
  return {
    ready: runs.map(({ probe }) => probe.readyAt! - probe.submitAt!),
    longestTask: runs.map(({ probe }) => longestTask(probe, probe.submitAt!)),
  };
}

function expectFocusKept(runs: Run[]) {
  const lost = runs.filter(({ probe }) => probe.focusLostAt != null).length;
  expect(lost, "runs where search lost focus right after the vault rendered").toBe(0);
}

/**
 * Locks, unlocks in the toolbar popup with `unlock`, and leaves a tab on the unlocked vault
 * for the next lock. Locking restarts the extension, which closes the observer.
 */
async function unlockRuns(
  context: BrowserContext,
  start: Page,
  unlock: (toolbar: ToolbarPopup) => Promise<void>,
): Promise<Run[]> {
  const url = await popupUrl(context);
  let tab = start;
  const runs: Run[] = [];

  for (let i = 0; i < WARM_UP_RUNS + PERF_RUNS; i++) {
    const lockTab = await lockAndReopen(context, tab);
    await new LockScreen(lockTab).waitUntilShown();
    await lockTab.close();

    const toolbar = await ToolbarPopup.observe(context);
    await toolbar.open();
    await toolbar.waitForLockScreen();
    await unlock(toolbar);
    const probe = await toolbar.read();

    if (i >= WARM_UP_RUNS) {
      runs.push({ probe, workerMeasures: await workerMeasures(context) });
    }
    await toolbar.observer.close();
    await settle();
    tab = await reopenPopup(context, url);
    await tab.waitForURL(EXTENSION_VAULT_URL);
  }

  return runs;
}

test.describe("extension Open and Unlock performance", () => {
  test.beforeEach(() => {
    test.setTimeout(PERF_TIMEOUT_MS);
  });

  test("opens the vault with a running and a stopped service worker", async ({
    context,
    popup,
  }) => {
    await logIn(popup);
    await popup.close();
    const toolbar = await ToolbarPopup.observe(context);
    const session = await context.newCDPSession(toolbar.observer);

    const open = async () => {
      await toolbar.open();
      return toolbar.read();
    };

    for (let i = 0; i < WARM_UP_RUNS; i++) {
      await open();
      await settle();
    }

    const warm: Run[] = [];
    for (let i = 0; i < PERF_RUNS; i++) {
      warm.push({ probe: await open() });
      await settle();
    }
    report("open-warm", warm, openMetrics(warm));

    const cold: Run[] = [];
    for (let i = 0; i < PERF_RUNS; i++) {
      await stopServiceWorker(session);
      const probe = await open();
      cold.push({ probe, workerMeasures: await workerMeasures(context) });
      await settle();
    }
    report("open-cold", cold, openMetrics(cold));

    expectFocusKept([...warm, ...cold]);
  });

  test("unlocks with the master password", async ({ context, popup }) => {
    const { password } = account();
    await logIn(popup);

    const runs = await unlockRuns(context, popup, (toolbar) =>
      toolbar.unlockWithMasterPassword(password),
    );

    report("unlock-master-password", runs, unlockMetrics(runs));
    expectFocusKept(runs);
  });

  test("unlocks with a PIN", async ({ context, popup }) => {
    await logIn(popup);
    const url = await popupUrl(context);
    const settings = new AccountSecurityPage(popup);
    await settings.open(url);
    await settings.setPin(PIN);
    await openExtensionVault({ popup, url });

    const runs = await unlockRuns(context, popup, (toolbar) => toolbar.unlockWithPin(PIN));

    report("unlock-pin", runs, unlockMetrics(runs));
    expectFocusKept(runs);
  });
});
