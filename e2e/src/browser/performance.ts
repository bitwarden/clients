import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { BrowserContext, CDPSession, Worker } from "@playwright/test";

import { E2E_STATE_DIR } from "../paths";

const EXTENSION_SCHEME = "chrome-extension:";
const SERVICE_WORKER_TARGET = "service_worker";
const STOP_TIMEOUT_MS = 15_000;
const STOP_POLL_MS = 50;
// Share of runs dropped from each end before the mean and standard deviation.
const TRIM_SHARE = 0.1;
// Kept across runs, unlike `test-results`, which Playwright empties before each one.
const RESULTS_DIR = join(E2E_STATE_DIR, "perf");

/** Runs per scenario, e.g. `E2E_PERF_RUNS=20`. */
export const PERF_RUNS = Number(process.env.E2E_PERF_RUNS ?? 12);

/**
 * CPU slowdown for the popup, e.g. `E2E_PERF_CPU_THROTTLE=4`. Chromium only throttles pages,
 * so the service worker always runs at full speed.
 */
export const CPU_THROTTLE = Number(process.env.E2E_PERF_CPU_THROTTLE ?? 1);

/**
 * What the probe saw in one toolbar popup. Times are `performance.now()` values of the popup,
 * so 0 is its navigation start.
 */
export type ProbeResult = {
  /** When the popup was asked to open: before 0, while Chrome creates its window. */
  openAt: number;
  /** First frame with a vault row visible. */
  listAt: number | null;
  /** First frame with the vault search field focused. */
  focusAt: number | null;
  /** Vault Render Complete: the first frame with both. */
  readyAt: number | null;
  /** The frame after Ready. A long task that delays Ready's paint delays this too. */
  readyFrameAt: number | null;
  /** Frames within two seconds of Ready where the top vault row became another element or moved. */
  listChanges: number[];
  /** Set when the search field lost focus within two seconds of `readyAt`. */
  focusLostAt: number | null;
  /** When the unlock form was submitted, if it was. */
  submitAt: number | null;
  /** When the probe started watching the popup. Size samples begin here. */
  attachAt: number;
  /** The popup's load event, when Chrome shows the popup and first sizes it. */
  loadAt: number | null;
  /** Tasks over 50 ms, as [start, duration]. */
  longTasks: [number, number][];
  /** First Contentful Paint. */
  fcpAt: number | null;
  /** Every Largest Contentful Paint candidate, in order; the last one before input is the LCP. */
  lcp: LcpEntry[];
  /** Layout shifts, as [start, score, after recent input]. */
  layoutShifts: [number, number, boolean][];
  /** The popup's inner size, as [time, width, height], each time it changed. */
  sizes: [number, number, number][];
  /** The `html` element's classes at Ready, which carry the popup's height class. */
  htmlClass: string | null;
  /** `screen.availHeight` as the popup saw it. */
  screenAvailHeight: number;
  /** `performance.now()` origin as wall-clock ms, to line up with other documents. */
  timeOrigin: number;
  /** The app's own `performance.measure` entries, as [name, start, duration]. */
  measures: [string, number, number][];
};

/** One Largest Contentful Paint candidate. `rect` is [x, y, width, height] in CSS px. */
export type LcpEntry = {
  at: number;
  size: number;
  element: string | null;
  rect: [number, number, number, number] | null;
};

/** The extension's running service worker, if any. */
export function extensionWorker(context: BrowserContext): Worker | undefined {
  return context.serviceWorkers().find((worker) => worker.url().startsWith(EXTENSION_SCHEME));
}

/** The app's `performance.measure` entries in the service worker, as [name, start, duration]. */
export async function workerMeasures(context: BrowserContext): Promise<[string, number, number][]> {
  const worker = extensionWorker(context);
  if (worker == null) {
    return [];
  }

  return worker.evaluate(() =>
    performance
      .getEntriesByType("measure")
      .map((entry): [string, number, number] => [entry.name, entry.startTime, entry.duration]),
  );
}

/** Messages and storage writes the service worker saw, by name, since `countTraffic` started. */
export type Traffic = {
  /** `runtime.sendMessage` the worker received, by `command`, then by sender. */
  received: Record<string, number>;
  /** `runtime.sendMessage` the worker sent, by `command`. */
  sent: Record<string, number>;
  /** Port connections and messages, by port name. */
  ports: Record<string, number>;
  /** Writes to `chrome.storage`, by area and key, with ids replaced. */
  writes: Record<string, number>;
  /** Wall-clock ms each received message was first and last seen, by the same names. */
  seen: Record<string, [number, number]>;
};

/**
 * Counts what the service worker sends, receives and writes from now on. Listening in the worker
 * catches the popup's messages and writes from its first script, which the probe attaches too late
 * to see. Payloads are never read, only command, port and key names.
 */
export async function countTraffic(context: BrowserContext) {
  const worker = extensionWorker(context);
  if (worker == null) {
    throw new Error("No running service worker to count traffic in.");
  }

  await worker.evaluate(() => {
    const { chrome } = globalThis as any;
    const scope = globalThis as any;
    const bump = (bucket: Record<string, number>, key: string) =>
      (bucket[key] = (bucket[key] ?? 0) + 1);
    const anonymize = (key: string) =>
      key.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "<id>");

    scope.__bitwardenPerfTraffic = { received: {}, sent: {}, ports: {}, writes: {}, seen: {} };
    if (scope.__bitwardenPerfTrafficListening) {
      return;
    }
    scope.__bitwardenPerfTrafficListening = true;
    const traffic = () => scope.__bitwardenPerfTraffic;

    chrome.runtime.onMessage.addListener((message: any, sender: any) => {
      const from = sender.tab != null ? "tab" : sender.url?.includes("popup") ? "popup" : "other";
      const name = `${message?.command ?? "?"} <- ${from}`;
      bump(traffic().received, name);
      const now = performance.timeOrigin + performance.now();
      traffic().seen[name] = [traffic().seen[name]?.[0] ?? now, now];
    });
    chrome.runtime.onConnect.addListener((port: any) => {
      bump(traffic().ports, `${port.name} connect`);
      port.onMessage.addListener(() => bump(traffic().ports, `${port.name} message`));
    });
    chrome.storage.onChanged.addListener((changes: Record<string, unknown>, area: string) => {
      for (const key of Object.keys(changes)) {
        bump(traffic().writes, `${area} ${anonymize(key)}`);
      }
    });
    const send = chrome.runtime.sendMessage.bind(chrome.runtime);
    chrome.runtime.sendMessage = (message: any, ...rest: unknown[]) => {
      bump(traffic().sent, message?.command ?? "?");
      return send(message, ...rest);
    };
  });
}

/** What the worker counted since the last `countTraffic`. */
export async function readTraffic(context: BrowserContext): Promise<Traffic> {
  const worker = extensionWorker(context);
  if (worker == null) {
    throw new Error("No running service worker to read traffic from.");
  }

  return worker.evaluate(() => structuredClone((globalThis as any).__bitwardenPerfTraffic));
}

/** Total count in a `Traffic` bucket. */
export function total(bucket: Record<string, number>): number {
  return Object.values(bucket).reduce((sum, count) => sum + count, 0);
}

/**
 * Cumulative Layout Shift: the largest session window of shifts not caused by input, where a
 * window ends after a 1 s gap or at 5 s.
 */
export function cumulativeLayoutShift(shifts: [number, number, boolean][]): number {
  let largest = 0;
  let current = 0;
  let windowStart = -Infinity;
  let last = -Infinity;
  for (const [at, value, hadRecentInput] of shifts) {
    if (hadRecentInput) {
      continue;
    }
    if (at - last > 1_000 || at - windowStart > 5_000) {
      current = 0;
      windowStart = at;
    }
    current += value;
    last = at;
    largest = Math.max(largest, current);
  }

  return largest;
}

/** The LCP as of `until`: the last candidate at or before it, and after `from`. */
export function largestContentfulPaint(
  probe: ProbeResult,
  from = 0,
  until = Infinity,
): LcpEntry | undefined {
  return probe.lcp.filter(({ at }) => at >= from && at <= until).at(-1);
}

/**
 * How many times the popup changed size after Chrome showed it at its load event. The first sample
 * is the starting size, not a change. Undercounts if the probe attached after load.
 */
export function resizesAfterLoad(probe: ProbeResult): number {
  const loadAt = probe.loadAt ?? Infinity;
  return probe.sizes.slice(1).filter(([at]) => at > loadAt).length;
}

async function workerTargetIds(session: CDPSession): Promise<string[]> {
  const { targetInfos } = await session.send("Target.getTargets");

  return targetInfos
    .filter(
      (target) =>
        target.type === SERVICE_WORKER_TARGET && target.url.startsWith(`${EXTENSION_SCHEME}//`),
    )
    .map((target) => target.targetId);
}

/**
 * Stops the extension's service worker, as Chrome does after it idles, so the next popup open
 * starts it again. Resends the close on every poll: the first one can be dropped while the
 * worker is busy.
 */
export async function stopServiceWorker(session: CDPSession) {
  const deadline = Date.now() + STOP_TIMEOUT_MS;

  while (Date.now() < deadline) {
    const running = await workerTargetIds(session);
    if (running.length === 0) {
      return;
    }

    await Promise.all(
      running.map((targetId) =>
        session.send("Target.closeTarget", { targetId }).catch((): void => undefined),
      ),
    );
    await new Promise((resolve) => setTimeout(resolve, STOP_POLL_MS));
  }

  throw new Error("The extension's service worker never stopped.");
}

export type Summary = {
  n: number;
  median: number;
  mean: number;
  sd: number;
  p75: number;
  p95: number;
  min: number;
  max: number;
};

/** Nearest-rank percentile of sorted values. */
function percentile(sorted: number[], p: number): number {
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)];
}

/** Median and percentiles from all runs that reported it; mean and standard deviation with each end trimmed. */
export function summarize(values: number[]): Summary {
  // A metric the browser did not report, such as an LCP that never fired, is NaN and left out.
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  const cut = Math.floor(sorted.length * TRIM_SHARE);
  const trimmed = sorted.slice(cut, sorted.length - cut);
  const mean = trimmed.reduce((sum, value) => sum + value, 0) / trimmed.length;
  const variance =
    trimmed.reduce((sum, value) => sum + (value - mean) ** 2, 0) / Math.max(1, trimmed.length - 1);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;

  return {
    n: sorted.length,
    median,
    mean,
    sd: Math.sqrt(variance),
    p75: percentile(sorted, 75),
    p95: percentile(sorted, 95),
    min: sorted[0],
    max: sorted[sorted.length - 1],
  };
}

/** Names a run's results after its account, CPU throttle and build, e.g. `perf-10k-cpu4x-poc1`. */
export function runLabel(): string {
  const account = process.env.E2E_ACCOUNT ?? "default";
  const build = process.env.E2E_PERF_BUILD_LABEL;
  return [account, CPU_THROTTLE === 1 ? null : `cpu${CPU_THROTTLE}x`, build]
    .filter((part) => part != null)
    .join("-");
}

/** Writes a scenario's raw runs and summaries to `.debug/e2e/perf/`, and prints the summaries. */
export function report(
  scenario: string,
  runs: Record<string, unknown>[],
  metrics: Record<string, number[]>,
  notes: Record<string, unknown> = {},
) {
  const account = process.env.E2E_ACCOUNT ?? "default";
  const label = runLabel();
  const summaries = Object.fromEntries(
    Object.entries(metrics).map(([name, values]) => [name, summarize(values)]),
  );

  const date = new Date().toISOString();
  mkdirSync(RESULTS_DIR, { recursive: true });
  writeFileSync(
    join(RESULTS_DIR, `${label}-${scenario}-${date.replace(/[:.]/g, "-")}.json`),
    JSON.stringify(
      {
        account,
        cpuThrottle: CPU_THROTTLE,
        build: process.env.E2E_PERF_BUILD_LABEL ?? null,
        scenario,
        date,
        summaries,
        notes,
        runs,
      },
      null,
      2,
    ),
  );

  // eslint-disable-next-line no-console -- the run's result is the point of a perf scenario
  console.table(
    Object.fromEntries(
      Object.entries(summaries).map(([name, s]) => [
        `${label} ${scenario} ${name}`,
        Object.fromEntries(Object.entries(s).map(([k, v]) => [k, Math.round(v * 1000) / 1000])),
      ]),
    ),
  );
  if (Object.keys(notes).length > 0) {
    // eslint-disable-next-line no-console -- the run's result is the point of a perf scenario
    console.log(`${label} ${scenario}`, JSON.stringify(notes, null, 2));
  }
}
