/**
 * Traces the popup's main thread between a start mark and Vault Render Complete. The probe's
 * long-task observer misses work such as the SDK's synchronous WASM key derivation, so this reads
 * the tasks from a Chromium trace instead. Tracing slows the browser: a traced run is never timed.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { E2E_STATE_DIR } from "../paths";

import { DevToolsConnection } from "./popup-screencast";

/** Marks the probe writes with `console.timeStamp`, see `toolbar-popup.ts`. */
export const TraceStart = Object.freeze({
  Attach: "bw-perf-attach",
  Submit: "bw-perf-submit",
} as const);
export type TraceStart = (typeof TraceStart)[keyof typeof TraceStart];

const READY_TIMESTAMP = "bw-perf-ready";
const TRACE_DIR = join(E2E_STATE_DIR, "perf", "traces");
const CATEGORIES = [
  "toplevel",
  "devtools.timeline",
  "disabled-by-default-devtools.timeline",
  "v8.execute",
  "disabled-by-default-v8.cpu_profiler",
];
const TOP_LEVEL_TASKS = new Set(["RunTask", "ThreadControllerImpl::RunTask"]);
const LONG_TASK_MS = 50;
const READ_CHUNK = 1 << 20;

type TraceEvent = {
  name: string;
  cat: string;
  ph: string;
  pid: number;
  tid: number;
  ts: number;
  dur?: number;
  args?: any;
};

/** Main-thread work between the start mark and ready, in ms from the start mark. */
export type MainThreadBlock = {
  /** Start mark to ready, as the trace saw it. */
  window: number;
  /** Time the main thread spent in tasks. */
  busy: number;
  longestTask: number;
  /** Tasks over 50 ms as [start, duration, what ran longest inside it]. */
  longTasks: [number, number, string][];
};

async function readStream(connection: DevToolsConnection, handle: string): Promise<string> {
  let text = "";
  for (;;) {
    const { data, eof, base64Encoded } = await connection.send("IO.read", {
      handle,
      size: READ_CHUNK,
    });
    text += base64Encoded ? Buffer.from(data, "base64").toString("utf8") : data;
    if (eof) {
      await connection.send("IO.close", { handle });
      return text;
    }
  }
}

/** The longest named JS call inside a task, so a long task says what it ran. */
function heaviestChild(events: TraceEvent[], task: TraceEvent): string {
  const end = task.ts + (task.dur ?? 0);
  const children = events.filter(
    (e) =>
      e.ph === "X" &&
      e !== task &&
      e.ts >= task.ts &&
      e.ts < end &&
      (e.name === "FunctionCall" || e.name === "EvaluateScript" || e.name === "V8.Execute"),
  );
  const heaviest = children.sort((a, b) => (b.dur ?? 0) - (a.dur ?? 0))[0];
  if (heaviest == null) {
    return "?";
  }
  const data = heaviest.args?.data ?? {};
  const where = data.url ? ` ${String(data.url).split("/").pop()}:${data.lineNumber ?? "?"}` : "";
  return `${heaviest.name} ${data.functionName || ""}${where}`.trim();
}

function analyze(events: TraceEvent[], from: TraceStart): MainThreadBlock {
  const stamp = (message: string) =>
    events.find((e) => e.name === "TimeStamp" && e.args?.data?.message === message);
  const start = stamp(from);
  const ready = stamp(READY_TIMESTAMP);
  if (start == null || ready == null) {
    throw new Error(`The trace has no ${from} or ready mark from the popup.`);
  }

  const thread = events.filter(
    (e) => e.pid === start.pid && e.tid === start.tid && e.ts >= start.ts && e.ts <= ready.ts,
  );
  // Chromium nests one task event in another; keep only the outermost.
  const tasks: TraceEvent[] = [];
  for (const event of thread
    .filter((e) => e.ph === "X" && TOP_LEVEL_TASKS.has(e.name))
    .sort((a, b) => a.ts - b.ts)) {
    const outer = tasks.at(-1);
    if (outer == null || event.ts >= outer.ts + (outer.dur ?? 0)) {
      tasks.push(event);
    }
  }
  const ms = (us: number) => us / 1000;
  const longTasks = tasks
    .filter((t) => ms(t.dur ?? 0) > LONG_TASK_MS)
    .map((t): [number, number, string] => [
      ms(t.ts - start.ts),
      ms(t.dur ?? 0),
      heaviestChild(thread, t),
    ]);

  return {
    window: ms(ready.ts - start.ts),
    busy: ms(tasks.reduce((sum, t) => sum + (t.dur ?? 0), 0)),
    longestTask: Math.max(0, ...tasks.map((t) => ms(t.dur ?? 0))),
    longTasks,
  };
}

async function stopTracing(connection: DevToolsConnection): Promise<TraceEvent[]> {
  const complete = new Promise<string>((resolve) =>
    connection.on(({ method, params }) => {
      if (method === "Tracing.tracingComplete") {
        resolve(params.stream);
      }
    }),
  );
  await connection.send("Tracing.end");
  const trace = JSON.parse(await readStream(connection, await complete));
  return Array.isArray(trace) ? trace : trace.traceEvents;
}

/**
 * Runs `run` under a browser-wide trace and measures the popup's main thread from `from` to ready.
 * With `saveAs`, also writes the trace for the DevTools Performance panel and returns its path.
 */
export async function traceMainThread<T>(
  port: string,
  from: TraceStart,
  run: () => Promise<T>,
  saveAs?: string,
): Promise<{ result: T; block: MainThreadBlock; file?: string }> {
  const connection = await DevToolsConnection.connect(port);
  try {
    await connection.send("Tracing.start", {
      transferMode: "ReturnAsStream",
      traceConfig: { includedCategories: CATEGORIES, recordMode: "recordUntilFull" },
    });
    const result = await run();
    const events = await stopTracing(connection);
    let file: string | undefined;
    if (saveAs != null) {
      mkdirSync(TRACE_DIR, { recursive: true });
      file = join(TRACE_DIR, `${saveAs}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
      writeFileSync(file, JSON.stringify({ traceEvents: events }));
    }
    return { result, block: analyze(events, from), file };
  } finally {
    connection.close();
  }
}
