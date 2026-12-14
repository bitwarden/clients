import { readdirSync, readFileSync } from "node:fs";
import { createServer, Server } from "node:http";
import { join } from "node:path";

import { BrowserContext, Page } from "@playwright/test";

import { AccountSecurityPage } from "../../src/browser/account-security";
import { lockAndReopen } from "../../src/browser/account-switcher";
import { freePort } from "../../src/browser/firefox/remote-debugging";
import { expect, popupUrl, reopenPopup, test, watchRestart } from "../../src/browser/fixtures";
import { MainThreadBlock, traceMainThread, TraceStart } from "../../src/browser/main-thread-trace";
import {
  countTraffic,
  cumulativeLayoutShift,
  largestContentfulPaint,
  PERF_RUNS,
  ProbeResult,
  readTraffic,
  report,
  resizesAfterLoad,
  runLabel,
  stopServiceWorker,
  total,
  Traffic,
  workerMeasures,
} from "../../src/browser/performance";
import {
  CHROME_DEBUG_PORT,
  Mark,
  PopupScreencast,
  writeFilmstrip,
} from "../../src/browser/popup-screencast";
import { ToolbarPopup } from "../../src/browser/toolbar-popup";
import { account } from "../../src/credentials";
import { LockScreen } from "../../src/lock-screen";
import { LOGIN_EMAIL_INPUT, LoginPage } from "../../src/login";
import { E2E_STATE_DIR } from "../../src/paths";
import { EXTENSION_VAULT_URL, openExtensionVault } from "../../src/shared/clients";

const PIN = "1234";
// Not measured: the first open after login still runs post-login work.
const WARM_UP_RUNS = 2;
// Spaces the opens out, so one run's teardown does not overlap the next one's start.
const SETTLE_MS = 2_000;
// Local copies of login pages, scripts and remote files removed so runs repeat. Not in the repo:
// they are other sites' pages. Any `*.html` here is a site; a page may frame another file here.
const SITES_DIR = join(E2E_STATE_DIR, "perf", "sites");
const FRAME_ONLY_SITES = new Set(["login-frame.html"]);
const HOST = "127.0.0.1";
// Enough to see whether the main-thread block repeats; each traced unlock takes seconds to read.
const TRACED_RUNS = 3;
// A small laptop screen: leaves the popup less than its full 600 px after the browser's frame.
const SMALL_SCREEN_HEIGHT = 650;
const PERF_TIMEOUT_MS = 45 * 60_000;
const LOG_OUT_TIMEOUT_MS = 60_000;
// A login syncs and decrypts the whole vault before the popup reaches it.
const LOG_IN_TIMEOUT_MS = 120_000;

type Run = {
  probe: ProbeResult;
  workerMeasures?: [string, number, number][];
  traffic?: Traffic;
};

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

/** LCP as of Vault Render Complete plus the focus watch. */
function lcpOf(probe: ProbeResult) {
  return largestContentfulPaint(probe, 0, probe.readyAt! + 1_000);
}

/** How often each element was the LCP element, so a run where it was not the list stands out. */
function lcpElements(runs: Run[]) {
  const counts: Record<string, number> = {};
  for (const { probe } of runs) {
    const element = lcpOf(probe)?.element ?? "none";
    counts[element] = (counts[element] ?? 0) + 1;
  }
  return counts;
}

/** Open time per run: the open request to Vault Render Complete. */
function openMetrics(runs: Run[]): Record<string, number[]> {
  const metrics: Record<string, number[]> = {
    ready: runs.map(({ probe }) => probe.readyAt! - probe.openAt),
    window: runs.map(({ probe }) => -probe.openAt),
    page: runs.map(({ probe }) => probe.readyAt!),
    readyFrame: runs.map(({ probe }) => probe.readyFrameAt! - probe.openAt),
    listChanges: runs.map(({ probe }) => probe.listChanges.length),
    list: runs.map(({ probe }) => probe.listAt!),
    focus: runs.map(({ probe }) => probe.focusAt!),
    fcp: runs.map(({ probe }) => probe.fcpAt ?? NaN),
    lcp: runs.map(({ probe }) => lcpOf(probe)?.at ?? NaN),
    cls: runs.map(({ probe }) => cumulativeLayoutShift(probe.layoutShifts)),
    resizes: runs.map(({ probe }) => resizesAfterLoad(probe)),
    longestTask: runs.map(({ probe }) => longestTask(probe, 0)),
  };
  if (runs.every(({ traffic }) => traffic != null)) {
    metrics.messages = runs.map(({ traffic }) => total(traffic!.received) + total(traffic!.sent));
    metrics.portMessages = runs.map(({ traffic }) => total(traffic!.ports));
    metrics.storageWrites = runs.map(({ traffic }) => total(traffic!.writes));
  }
  return metrics;
}

/** Unlock or login time per run: submission to Vault Render Complete. */
function submitMetrics(runs: Run[]): Record<string, number[]> {
  return {
    ready: runs.map(({ probe }) => probe.readyAt! - probe.submitAt!),
    cls: runs.map(({ probe }) =>
      cumulativeLayoutShift(probe.layoutShifts.filter(([at]) => at >= probe.submitAt!)),
    ),
    longestTask: runs.map(({ probe }) => longestTask(probe, probe.submitAt!)),
  };
}

/** Popup-relative ms when the page-details request was sent and its last frame answered. */
function pageDetails(run: Run): { requested: number; answered: number } | undefined {
  const seen = run.traffic?.seen ?? {};
  const requested = seen["collectPageDetailsForPopup <- popup"]?.[0];
  const answered = seen["collectPageDetailsResponse <- tab"]?.[1];
  if (requested == null || answered == null) {
    return undefined;
  }
  return {
    requested: requested - run.probe.timeOrigin,
    answered: answered - run.probe.timeOrigin,
  };
}

function siteFiles(): string[] {
  try {
    return readdirSync(SITES_DIR).filter((f) => f.endsWith(".html") && !FRAME_ONLY_SITES.has(f));
  } catch {
    return [];
  }
}

/** Serves `SITES_DIR` on a free local port. */
async function serveSites(): Promise<{ server: Server; origin: string }> {
  const port = await freePort();
  const server = createServer((request, response) => {
    const file = new URL(request.url ?? "/", `http://${HOST}`).pathname.slice(1);
    if (!/^[\w.-]+\.html$/.test(file)) {
      response.writeHead(404).end();
      return;
    }
    try {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end(readFileSync(join(SITES_DIR, file)));
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve) => server.listen(port, HOST, resolve));
  return { server, origin: `http://${HOST}:${port}` };
}

/** The traffic of the first run, as a sample of what one open sends and writes. */
function trafficSample(runs: Run[]) {
  return runs.find(({ traffic }) => traffic != null)?.traffic;
}

function expectFocusKept(runs: Run[]) {
  const lost = runs.filter(({ probe }) => probe.focusLostAt != null).length;
  expect(lost, "runs where search lost focus right after the vault rendered").toBe(0);
}

/**
 * Locks, unlocks in the toolbar popup with `unlock`, and leaves a tab on the unlocked vault
 * for the next lock. Locking restarts the extension, which closes the observer.
 */
async function unlockOnce(
  context: BrowserContext,
  tab: Page,
  unlock: (toolbar: ToolbarPopup) => Promise<void>,
): Promise<{ probe: ProbeResult; tab: Page; workerMeasures: [string, number, number][] }> {
  const lockTab = await lockAndReopen(context, tab);
  await new LockScreen(lockTab).waitUntilShown();
  await lockTab.close();

  const toolbar = await ToolbarPopup.observe(context);
  await toolbar.open();
  await toolbar.waitForLockScreen();
  await unlock(toolbar);
  const probe = await toolbar.read();
  const measures = await workerMeasures(context);

  await toolbar.observer.close();
  await settle();
  const next = await reopenPopup(context, await popupUrl(context));
  await next.waitForURL(EXTENSION_VAULT_URL);

  return { probe, tab: next, workerMeasures: measures };
}

/**
 * Logs out, logs in again in the toolbar popup, and leaves a tab on the unlocked vault for the next
 * log out. Logs out from the lock screen, the one place the popup offers it without a menu.
 */
async function logInOnce(
  context: BrowserContext,
  tab: Page,
): Promise<{ probe: ProbeResult; tab: Page }> {
  const { email, password } = account();
  const url = await popupUrl(context);
  const lockTab = await lockAndReopen(context, tab);
  const lockScreen = new LockScreen(lockTab);
  await lockScreen.waitUntilShown();
  // Logging out restarts the extension, like locking, which closes its pages.
  const restarted = await watchRestart(context, lockTab);
  await lockScreen.logOut();
  await restarted();
  const loginTab = await reopenPopup(context, url);
  await expect(loginTab.getByTestId(LOGIN_EMAIL_INPUT)).toBeVisible({
    timeout: LOG_OUT_TIMEOUT_MS,
  });
  await loginTab.close();

  const toolbar = await ToolbarPopup.observe(context);
  await toolbar.open();
  await toolbar.logIn(email, password);
  const probe = await toolbar.read();

  await toolbar.observer.close();
  await settle();
  const next = await reopenPopup(context, url);
  await next.waitForURL(EXTENSION_VAULT_URL, { timeout: LOG_IN_TIMEOUT_MS });

  return { probe, tab: next };
}

async function unlockRuns(
  context: BrowserContext,
  start: Page,
  unlock: (toolbar: ToolbarPopup) => Promise<void>,
): Promise<{ runs: Run[]; tab: Page }> {
  let tab = start;
  const runs: Run[] = [];

  for (let i = 0; i < WARM_UP_RUNS + PERF_RUNS; i++) {
    const result = await unlockOnce(context, tab, unlock);
    tab = result.tab;
    if (i >= WARM_UP_RUNS) {
      runs.push({ probe: result.probe, workerMeasures: result.workerMeasures });
    }
  }

  return { runs, tab };
}

function openMarks(probe: ProbeResult): Mark[] {
  const lcp = lcpOf(probe);
  return [
    { name: "FCP", at: probe.fcpAt ?? NaN, presented: true },
    { name: "LCP", at: lcp?.at ?? NaN, presented: true, lcp },
    { name: "Ready", at: probe.readyAt!, presented: false },
  ].filter(({ at }) => Number.isFinite(at));
}

/**
 * No LCP mark: LCP never resets in a single-page app, and the lock and login screens' headings are
 * larger than anything the vault paints, so it stays on them. Ready is the unlock and login metric.
 */
function submitMarks(probe: ProbeResult): Mark[] {
  return [
    { name: "Submit", at: probe.submitAt!, presented: false },
    { name: "Ready", at: probe.readyAt!, presented: false },
  ];
}

/**
 * With `E2E_CHROME_DEBUG_PORT` set, traces `TRACED_RUNS` more unlocks and reports how long the
 * popup's main thread was busy between submit and ready. Not timed: tracing slows the browser.
 */
async function traceUnlocks(
  scenario: string,
  context: BrowserContext,
  start: Page,
  unlock: (toolbar: ToolbarPopup) => Promise<void>,
): Promise<Page> {
  if (CHROME_DEBUG_PORT == null) {
    return start;
  }

  let tab = start;
  const blocks: MainThreadBlock[] = [];
  for (let i = 0; i < TRACED_RUNS; i++) {
    const { result, block } = await traceMainThread(CHROME_DEBUG_PORT, TraceStart.Submit, () =>
      unlockOnce(context, tab, unlock),
    );
    tab = result.tab;
    blocks.push(block);
  }
  reportMainThread(scenario, blocks);
  return tab;
}

/**
 * With `E2E_CHROME_DEBUG_PORT` set, traces `TRACED_RUNS` more opens from attach to Vault Render
 * Complete, and saves the last trace for the DevTools Performance panel.
 */
async function traceOpens(scenario: string, open: () => Promise<ProbeResult>): Promise<void> {
  if (CHROME_DEBUG_PORT == null) {
    return;
  }

  const blocks: MainThreadBlock[] = [];
  let file: string | undefined;
  for (let i = 0; i < TRACED_RUNS; i++) {
    const last = i === TRACED_RUNS - 1;
    const traced = await traceMainThread(
      CHROME_DEBUG_PORT,
      TraceStart.Attach,
      open,
      last ? `${runLabel()}-${scenario}` : undefined,
    );
    blocks.push(traced.block);
    file = traced.file ?? file;
    await settle();
  }
  reportMainThread(scenario, blocks, file);
}

function reportMainThread(scenario: string, blocks: MainThreadBlock[], trace?: string): void {
  report(
    `${scenario}-main-thread`,
    blocks,
    {
      window: blocks.map((b) => b.window),
      busy: blocks.map((b) => b.busy),
      longestTask: blocks.map((b) => b.longestTask),
    },
    { longTasks: blocks.map((b) => b.longTasks), trace },
  );
}

/**
 * With `E2E_CHROME_DEBUG_PORT` set, records one more run of a scenario frame by frame and writes
 * its filmstrip. Not timed: recording holds the popup at its start. Connects only now, so the
 * timed runs before it never wait on the recorder.
 */
async function filmstrip(
  scenario: string,
  run: () => Promise<ProbeResult>,
  marks: (probe: ProbeResult) => Mark[],
  {
    zero = () => 0,
    screenHeight,
  }: { zero?: (probe: ProbeResult) => number; screenHeight?: number } = {},
) {
  if (CHROME_DEBUG_PORT == null) {
    return;
  }

  const screencast = await PopupScreencast.connect(CHROME_DEBUG_PORT);
  try {
    screencast.arm(screenHeight);
    const probe = await run();
    const frames = await screencast.stop();
    const dir = writeFilmstrip(
      `${runLabel()}-${scenario}`,
      probe,
      frames,
      marks(probe),
      zero(probe),
      [
        `resizes after load: ${resizesAfterLoad(probe)}`,
        `sizes: ${probe.sizes.map(([at, w, h]) => `${Math.round(at)} ms ${w}×${h}`).join(", ")}`,
        `CLS: ${cumulativeLayoutShift(probe.layoutShifts).toFixed(3)}`,
        `html class at Ready: ${probe.htmlClass}`,
        `screen.availHeight: ${probe.screenAvailHeight}px`,
        `from the document start: open request ${Math.round(probe.openAt)} ms, submit ${
          probe.submitAt == null ? "none" : `${Math.round(probe.submitAt)} ms`
        }`,
      ],
    );
    // eslint-disable-next-line no-console -- where to find the screenshots
    console.log(`${scenario} filmstrip: ${dir}/index.html`);
  } finally {
    screencast.close();
  }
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
    const openCounted = async (): Promise<Run> => {
      await countTraffic(context);
      const probe = await open();
      return { probe, traffic: await readTraffic(context) };
    };

    for (let i = 0; i < WARM_UP_RUNS; i++) {
      await open();
      await settle();
    }

    const warm: Run[] = [];
    for (let i = 0; i < PERF_RUNS; i++) {
      warm.push(await openCounted());
      await settle();
    }
    report("open-warm", warm, openMetrics(warm), {
      lcpElements: lcpElements(warm),
      traffic: trafficSample(warm),
    });

    const cold: Run[] = [];
    for (let i = 0; i < PERF_RUNS; i++) {
      await stopServiceWorker(session);
      const probe = await open();
      cold.push({ probe, workerMeasures: await workerMeasures(context) });
      await settle();
    }
    report("open-cold", cold, openMetrics(cold), { lcpElements: lcpElements(cold) });

    await traceOpens("open-warm", open);

    await filmstrip("open-warm", open, openMarks);
    await settle();
    await filmstrip("open-warm-small-screen", open, openMarks, {
      screenHeight: SMALL_SCREEN_HEIGHT,
    });
    await settle();
    await filmstrip(
      "open-cold",
      async () => {
        await stopServiceWorker(session);
        return open();
      },
      openMarks,
    );

    expectFocusKept([...warm, ...cold]);
  });

  test("opens the vault on login pages", async ({ context, popup }) => {
    const sites = siteFiles();
    test.skip(sites.length === 0, `No login pages in ${SITES_DIR}; see e2e/README.md.`);

    await logIn(popup);
    await popup.close();
    const { server, origin } = await serveSites();
    const toolbar = await ToolbarPopup.observe(context);
    const openCounted = async (): Promise<Run> => {
      await countTraffic(context);
      await toolbar.open();
      const probe = await toolbar.read();
      return { probe, traffic: await readTraffic(context) };
    };

    try {
      for (const site of sites) {
        const scenario = `open-site-${site.replace(/\.html$/, "")}`;
        const page = await context.newPage();
        await page.goto(`${origin}/${site}`);
        await page.bringToFront();

        for (let i = 0; i < WARM_UP_RUNS; i++) {
          await openCounted();
          await settle();
        }
        const runs: Run[] = [];
        for (let i = 0; i < PERF_RUNS; i++) {
          runs.push(await openCounted());
          await settle();
        }

        report(
          scenario,
          runs,
          {
            ...openMetrics(runs),
            detailsRequested: runs.map((run) => pageDetails(run)?.requested ?? NaN),
            detailsAnswered: runs.map((run) => pageDetails(run)?.answered ?? NaN),
          },
          { lcpElements: lcpElements(runs), traffic: trafficSample(runs) },
        );
        await traceOpens(scenario, async () => (await openCounted()).probe);
        await filmstrip(scenario, async () => (await openCounted()).probe, openMarks);
        await page.close();
      }
    } finally {
      server.close();
    }
  });

  test("logs in with the master password", async ({ context, popup }) => {
    await logIn(popup);

    let tab = popup;
    const runs: Run[] = [];
    for (let i = 0; i < WARM_UP_RUNS + PERF_RUNS; i++) {
      const result = await logInOnce(context, tab);
      tab = result.tab;
      if (i >= WARM_UP_RUNS) {
        runs.push({ probe: result.probe });
      }
    }

    report("login-master-password", runs, submitMetrics(runs));
    await filmstrip(
      "login-master-password",
      async () => (await logInOnce(context, tab)).probe,
      submitMarks,
      { zero: (probe) => probe.submitAt! },
    );
    expectFocusKept(runs);
  });

  test("unlocks with the master password", async ({ context, popup }) => {
    const { password } = account();
    await logIn(popup);

    const unlock = (toolbar: ToolbarPopup) => toolbar.unlockWithMasterPassword(password);
    const { runs, tab } = await unlockRuns(context, popup, unlock);

    report("unlock-master-password", runs, submitMetrics(runs));
    const tracedTab = await traceUnlocks("unlock-master-password", context, tab, unlock);
    await filmstrip(
      "unlock-master-password",
      async () => (await unlockOnce(context, tracedTab, unlock)).probe,
      submitMarks,
      { zero: (probe) => probe.submitAt! },
    );
    expectFocusKept(runs);
  });

  test("unlocks with a PIN", async ({ context, popup }) => {
    await logIn(popup);
    const url = await popupUrl(context);
    const settings = new AccountSecurityPage(popup);
    await settings.open(url);
    await settings.setPin(PIN);
    await openExtensionVault({ popup, url });

    const unlock = (toolbar: ToolbarPopup) => toolbar.unlockWithPin(PIN);
    const { runs, tab } = await unlockRuns(context, popup, unlock);

    report("unlock-pin", runs, submitMetrics(runs));
    const tracedTab = await traceUnlocks("unlock-pin", context, tab, unlock);
    await filmstrip(
      "unlock-pin",
      async () => (await unlockOnce(context, tracedTab, unlock)).probe,
      submitMarks,
      { zero: (probe) => probe.submitAt! },
    );
    expectFocusKept(runs);
  });
});
