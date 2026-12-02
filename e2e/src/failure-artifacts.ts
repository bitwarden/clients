import { mkdirSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

import { drainRendererCapture, startRendererCapture } from "./desktop/renderer-capture";
import { TEST_RESULTS_DIR } from "./paths";

const TESTS_DIR = resolve(__dirname, "../tests");
const MAX_SLUG_LENGTH = 120;
const MAX_URL_LENGTH = 300;
const MAX_FRAMES = 5;
const SENSITIVE_NAME = "token|code|key|secret|password|auth|session|sig";
const SENSITIVE_PARAM = new RegExp(SENSITIVE_NAME, "i");
const SENSITIVE_QUERY_VALUE = new RegExp(
  `([?&][^=&\\s]*(?:${SENSITIVE_NAME})[^=&\\s]*=)[^&\\s'")]*`,
  "gi",
);

export interface ConsoleRecord {
  /** Epoch milliseconds. */
  time: number;
  /** Any client's level name: BiDi `warn`, CDP `warning`, console API `log`, ... */
  level: string;
  text: string;
  /** Source of the message, `url:line:column`. */
  location?: string;
}

export interface RequestRecord {
  /** Epoch milliseconds. */
  time: number;
  durationMs: number;
  method: string;
  url: string;
  resourceType: string;
  /** Absent while the request is in flight or when it failed. */
  status?: number;
  error?: string;
}

interface Capture {
  sessionId?: string;
  /** Epoch milliseconds the current test began; a BiDi event can arrive after the next test does. */
  since: number;
  console: ConsoleRecord[];
  requests: RequestRecord[];
  inFlight: Map<string, RequestRecord>;
}

interface BidiRequest {
  request: string;
  timings: { requestTime: number; responseEnd: number };
  /** Chrome's own resource type, such as `Fetch` or `Script`. */
  "goog:resourceType"?: string;
}

const BIDI_EVENTS = [
  "log.entryAdded",
  "network.beforeRequestSent",
  "network.responseCompleted",
  "network.fetchError",
];

const captures = new WeakMap<WebdriverIO.Browser, Capture>();

function slugify(text: string): string {
  return text
    .replace(/[^a-z0-9]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_SLUG_LENGTH);
}

/** The session's drivers by instance name, which is empty outside multiremote. */
function drivers(): Map<string, WebdriverIO.Browser> {
  if (!browser.isMultiremote) {
    return new Map([["", browser]]);
  }
  const multiremote = browser as unknown as WebdriverIO.MultiRemoteBrowser;
  return new Map(multiremote.instances.map((name) => [name, multiremote.getInstance(name)]));
}

function isDesktop(driver: WebdriverIO.Browser) {
  return !driver.isBidi && !!driver.electron;
}

function listen(driver: WebdriverIO.Browser, capture: Capture) {
  driver.on("log.entryAdded", (entry) => {
    const frames = (entry.stackTrace?.callFrames ?? []).slice(0, MAX_FRAMES);
    capture.console.push({
      time: entry.timestamp,
      level: entry.level,
      text: entry.text ?? "",
      location: frames.map((f) => `${f.url}:${f.lineNumber}:${f.columnNumber}`).join(" <- "),
    });
  });

  driver.on("network.beforeRequestSent", ({ request, timestamp }) => {
    capture.inFlight.set(request.request, {
      time: timestamp,
      durationMs: 0,
      method: request.method,
      url: request.url,
      resourceType:
        (request as BidiRequest)["goog:resourceType"] ||
        request.destination ||
        request.initiatorType ||
        "other",
    });
  });

  const finish = (request: BidiRequest, result: Partial<RequestRecord>) => {
    const started = capture.inFlight.get(request.request);
    if (started) {
      capture.inFlight.delete(request.request);
      const { requestTime, responseEnd } = request.timings;
      const durationMs = Math.max(0, responseEnd - requestTime);
      capture.requests.push({ ...started, ...result, durationMs });
    }
  };
  driver.on("network.responseCompleted", ({ request, response }) =>
    finish(request, { status: response.status }),
  );
  driver.on("network.fetchError", ({ request, errorText }) =>
    finish(request, { error: errorText || "error" }),
  );
}

/**
 * Starts recording a session once. A reloaded session is a new connection, so it starts again.
 * The electron service adds `driver.electron` in a `before` that runs in parallel with the
 * config's, so desktop is started from `beforeHook` instead.
 */
async function startCapture(driver: WebdriverIO.Browser): Promise<Capture> {
  let capture = captures.get(driver);
  if (!capture) {
    capture = { since: 0, console: [], requests: [], inFlight: new Map() };
    captures.set(driver, capture);
    if (driver.isBidi) {
      listen(driver, capture);
    }
  }
  if (capture.sessionId !== driver.sessionId) {
    capture.sessionId = driver.sessionId;
    capture.inFlight.clear();
    if (driver.isBidi) {
      await driver.sessionSubscribe({ events: BIDI_EVENTS });
    } else if (isDesktop(driver)) {
      await startRendererCapture(driver);
    }
  }
  return capture;
}

/** Moves what the desktop app's main process buffered into the capture. */
async function collect(driver: WebdriverIO.Browser, capture: Capture) {
  if (!isDesktop(driver)) {
    return;
  }
  const drained = await drainRendererCapture(driver);
  capture.console.push(...drained.console);
  capture.requests.push(...drained.requests);
  capture.inFlight = new Map(drained.pending.map((request, index) => [String(index), request]));
}

function normalizeLevel(level: string): string {
  switch (level) {
    case "error":
    case "assert":
      return "error";
    case "warn":
    case "warning":
      return "warn";
    case "debug":
    case "verbose":
      return "debug";
    default:
      return "info";
  }
}

/** Messages echo URLs, such as a blocked request's, which can carry credentials in the query. */
const cleanText = (text: string) =>
  text.replace(SENSITIVE_QUERY_VALUE, "$1REDACTED").replace(/\r?\n/g, "\\n");

export function formatConsole(records: ConsoleRecord[]): string {
  return records
    .map((record) => {
      const level = normalizeLevel(record.level);
      const where = record.location && level !== "info" && level !== "debug" ? record.location : "";
      const time = new Date(record.time).toISOString();
      return `${time} [${level}] ${cleanText(`${record.text}${where ? ` (${where})` : ""}`)}`;
    })
    .join("\n");
}

/** Keeps the query parameters' names but not the values that could carry credentials. */
function redactUrl(raw: string): string {
  let url = raw;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "data:" || parsed.protocol === "blob:") {
      return `${parsed.protocol}...`;
    }
    for (const name of [...parsed.searchParams.keys()]) {
      if (SENSITIVE_PARAM.test(name)) {
        parsed.searchParams.set(name, "REDACTED");
      }
    }
    url = parsed.toString();
  } catch {
    // Not a URL: kept as is, capped below.
  }
  return url.slice(0, MAX_URL_LENGTH);
}

export function formatNetwork(records: RequestRecord[], inFlight: RequestRecord[]): string {
  const line = (record: RequestRecord, outcome: string) =>
    [
      new Date(record.time).toISOString(),
      record.method,
      outcome,
      record.resourceType.toLowerCase(),
      `${Math.round(record.durationMs)}ms`,
      redactUrl(record.url),
    ].join(" ");

  return [
    ...records.map((record) => ({
      record,
      text: line(
        record,
        record.error !== undefined ? `FAILED(${record.error})` : String(record.status ?? "-"),
      ),
    })),
    ...inFlight.map((record) => ({ record, text: line(record, "PENDING") })),
  ]
    .sort((a, b) => a.record.time - b.record.time)
    .map(({ text }) => text)
    .join("\n");
}

/**
 * Writes each session's screenshot, console and network log under
 * `test-results/<spec>/<title>/`, prefixed with the instance name in a multiremote session. A
 * session that cannot be captured, such as one whose window closed, leaves a `capture-error.txt`
 * without keeping the others from being captured.
 */
async function saveFailureArtifacts(file: string, title: string) {
  const spec = relative(TESTS_DIR, file).replace(/\.e2e\.ts$/, "");
  const single = !browser.isMultiremote;
  const suffix = single ? `-${browser.capabilities.browserName ?? "browser"}` : "";
  const directory = join(TEST_RESULTS_DIR, spec, `${slugify(title)}${suffix}`);
  mkdirSync(directory, { recursive: true });

  for (const [name, driver] of drivers()) {
    const prefix = name ? `${name}-` : "";
    try {
      await driver.saveScreenshot(join(directory, `${prefix}screenshot.png`));
    } catch (error) {
      writeFileSync(join(directory, `${prefix}capture-error.txt`), String(error));
    }
    const capture = await startCapture(driver);
    await collect(driver, capture).catch((error) =>
      writeFileSync(join(directory, `${prefix}capture-error.txt`), String(error)),
    );
    const during = (record: { time: number }) => record.time >= capture.since;
    writeFileSync(
      join(directory, `${prefix}console.log`),
      formatConsole(capture.console.filter(during)),
    );
    writeFileSync(
      join(directory, `${prefix}network.log`),
      formatNetwork(capture.requests.filter(during), [...capture.inFlight.values()].filter(during)),
    );
  }
}

/** Failing tests, and hooks, keep a screenshot, console log and network log. Passing ones keep nothing. */
export const failureArtifactHooks: Pick<
  WebdriverIO.Config,
  "onReload" | "beforeHook" | "beforeTest" | "afterTest" | "afterHook"
> = {
  async onReload(_oldSessionId, newSessionId) {
    for (const driver of drivers().values()) {
      if (driver.sessionId === newSessionId && driver.isBidi) {
        await startCapture(driver);
      }
    }
  },

  async beforeHook() {
    for (const driver of drivers().values()) {
      await startCapture(driver);
    }
  },

  async beforeTest() {
    for (const driver of drivers().values()) {
      const capture = await startCapture(driver);
      await collect(driver, capture);
      capture.console.length = 0;
      capture.requests.length = 0;
      capture.since = Date.now();
    }
  },

  async afterTest(test, _context, { passed }) {
    if (!passed) {
      await saveFailureArtifacts(test.file, test.title);
    }
  },

  async afterHook(test, _context, { error }) {
    if (error) {
      await saveFailureArtifacts(test.file, test.title);
    }
  },
};
