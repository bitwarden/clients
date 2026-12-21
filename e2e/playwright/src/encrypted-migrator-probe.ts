// TESTING ONLY - DO NOT COMMIT. Observes the SDK encrypted migrator's background runs.
import { ConsoleMessage, expect, Page, TestInfo, Worker } from "@playwright/test";

// tracing-web marks: "<span> [<id>]: span-enter|span-exit|span-measure"
const SPAN = "encrypted_migration";
const RUN_TIMEOUT_MS = 30_000;

type Entry = { name: string; type: string; start: number; duration: number; detail: unknown };
type ProbeGlobal = { __migrations?: Entry[] };

export type Target = Page | Worker;

type Arg = string | null;

function run<R>(target: Target, fn: (arg: Arg) => R, arg: Arg): Promise<R> {
  return "goto" in target ? target.evaluate(fn, arg) : target.evaluate(fn, arg);
}

/** Records the migrator's marks as they arrive; the app clears the buffer past 10,000 entries. */
export async function watchMigrations(target: Target) {
  await run(
    target,
    (span: Arg) => {
      const g = globalThis as unknown as ProbeGlobal;
      if (g.__migrations != null) {
        return;
      }
      g.__migrations = [];
      const observer = new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          if (e.name.startsWith(span!)) {
            g.__migrations!.push({
              name: e.name,
              type: e.entryType,
              start: Math.round(e.startTime),
              duration: Math.round(e.duration),
              detail: (e as PerformanceMark).detail,
            });
          }
        }
      });
      observer.observe({ type: "mark", buffered: true });
      observer.observe({ type: "measure", buffered: true });
    },
    SPAN,
  );
}

export async function migrationEntries(target: Target): Promise<Entry[]> {
  return run(target, () => (globalThis as unknown as ProbeGlobal).__migrations ?? [], null);
}

export async function now(target: Target): Promise<number> {
  return run(target, () => Math.round(performance.now()), null);
}

/** Waits for more than `before` completed migration runs, then returns the new ones. */
export async function waitForRun(target: Target, before: number): Promise<Entry[]> {
  await expect
    .poll(async () => measures(await migrationEntries(target)).length, {
      timeout: RUN_TIMEOUT_MS,
      message: "No encrypted_migration span completed",
    })
    .toBeGreaterThan(before);
  return measures(await migrationEntries(target)).slice(before);
}

export function measures(entries: Entry[]): Entry[] {
  return entries.filter((e) => e.type === "measure");
}

/** Collects console warnings, errors, migration lines and uncaught errors of `target`. */
export function collectLogs(target: Target, label: string, sink: string[]) {
  const onConsole = (m: ConsoleMessage) => {
    const text = m.text();
    if (m.type() === "error" || m.type() === "warning" || /migrat/i.test(text)) {
      sink.push(`[${label}] ${m.type()}: ${text.slice(0, 500)}`);
    }
  };
  if ("goto" in target) {
    target.on("console", onConsole);
    target.on("pageerror", (e) => sink.push(`[${label}] pageerror: ${e.message}`));
  } else {
    target.on("console", onConsole);
  }
}

export async function report(testInfo: TestInfo, lines: string[]) {
  // eslint-disable-next-line no-console
  console.log(`\n=== ${testInfo.title} ===\n${lines.join("\n")}\n`);
  await testInfo.attach("probe", { body: lines.join("\n"), contentType: "text/plain" });
}
