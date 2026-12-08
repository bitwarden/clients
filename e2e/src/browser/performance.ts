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
  /** Set when the search field lost focus within a second of `readyAt`. */
  focusLostAt: number | null;
  /** When the unlock form was submitted, if it was. */
  submitAt: number | null;
  /** Tasks over 50 ms, as [start, duration]. */
  longTasks: [number, number][];
  /** `performance.now()` origin as wall-clock ms, to line up with other documents. */
  timeOrigin: number;
  /** The app's own `performance.measure` entries, as [name, start, duration]. */
  measures: [string, number, number][];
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

/** Median and percentiles from all runs; mean and standard deviation with each end trimmed. */
export function summarize(values: number[]): Summary {
  const sorted = [...values].sort((a, b) => a - b);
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

/** Writes a scenario's raw runs and summaries to `.debug/e2e/perf/`, and prints the summaries. */
export function report(
  scenario: string,
  runs: Record<string, unknown>[],
  metrics: Record<string, number[]>,
) {
  const account = process.env.E2E_ACCOUNT ?? "default";
  const label = CPU_THROTTLE === 1 ? account : `${account}-cpu${CPU_THROTTLE}x`;
  const summaries = Object.fromEntries(
    Object.entries(metrics).map(([name, values]) => [name, summarize(values)]),
  );

  const date = new Date().toISOString();
  mkdirSync(RESULTS_DIR, { recursive: true });
  writeFileSync(
    join(RESULTS_DIR, `${label}-${scenario}-${date.replace(/[:.]/g, "-")}.json`),
    JSON.stringify(
      { account, cpuThrottle: CPU_THROTTLE, scenario, date, summaries, runs },
      null,
      2,
    ),
  );

  // eslint-disable-next-line no-console -- the run's result is the point of a perf scenario
  console.table(
    Object.fromEntries(
      Object.entries(summaries).map(([name, s]) => [
        `${label} ${scenario} ${name}`,
        Object.fromEntries(Object.entries(s).map(([k, v]) => [k, Math.round(v * 10) / 10])),
      ]),
    ),
  );
}
