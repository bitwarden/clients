import { readFileSync } from "node:fs";
import { join } from "node:path";

import { BrowserContext, Page } from "@playwright/test";

import {
  LOCK_SCREEN,
  MASTER_PASSWORD_INPUT,
  MASTER_PASSWORD_UNLOCK_BUTTON,
  PIN_INPUT,
} from "../lock-screen";
import {
  LOGIN_CONTINUE_BUTTON,
  LOGIN_EMAIL_INPUT,
  LOGIN_MASTER_PASSWORD_INPUT,
  LOGIN_SUBMIT_BUTTON,
} from "../login";
import { BROWSER_BUILD_DIR } from "../paths";

import { popupUrl } from "./fixtures";
import { CPU_THROTTLE, LcpEntry, ProbeResult } from "./performance";

// Long enough to catch a re-render or a dialog that takes focus away just after the list shows.
const WATCH_MS = 2_000;
const READY_TIMEOUT_MS = 60_000;
// Slow enough that the observer's own polling barely competes with the popup, which shares its thread.
const OBSERVER_POLL_MS = 100;
const FOCUS_ATTEMPTS = 20;
const FOCUS_RETRY_MS = 250;
const OPEN_ATTEMPTS = 3;
const INACTIVE_WINDOW_ERROR = "inactive window";

/** An empty extension page: the side panel the manifest declares. */
async function observerUrl(context: BrowserContext): Promise<string> {
  const manifest = JSON.parse(readFileSync(join(BROWSER_BUILD_DIR, "manifest.json"), "utf8"));
  const path = manifest.side_panel?.default_path;
  if (path == null) {
    throw new Error("The extension manifest declares no side panel page to observe from.");
  }

  return new URL(`/${path}`, await popupUrl(context)).href;
}

/**
 * Drives the real toolbar popup, which Playwright does not attach to. An extension page, the
 * observer, opens it with `chrome.action.openPopup()` and reaches its window through
 * `chrome.extension.getViews()`. Both run on the main thread of the extension's renderer process.
 */
export class ToolbarPopup {
  private constructor(readonly observer: Page) {}

  /**
   * Opens the observer. An extension restart, e.g. on lock, closes it. Chromium's CPU throttle
   * slows the whole main thread, so throttling the observer slows the popup from its first script.
   */
  static async observe(context: BrowserContext): Promise<ToolbarPopup> {
    const observer = await context.newPage();
    await observer.goto(await observerUrl(context));
    if (CPU_THROTTLE !== 1) {
      const session = await context.newCDPSession(observer);
      await session.send("Emulation.setCPUThrottlingRate", { rate: CPU_THROTTLE });
    }

    return new ToolbarPopup(observer);
  }

  /**
   * Opens the popup, as a toolbar click would, and starts the probe in it. Chrome opens it only in
   * a focused window; if another app keeps focus, bring the observer to the front and try again.
   */
  async open() {
    for (let attempt = 1; ; attempt++) {
      try {
        await this.observer.evaluate(openWithProbe, {
          watchMs: WATCH_MS,
          focusAttempts: FOCUS_ATTEMPTS,
          focusRetryMs: FOCUS_RETRY_MS,
        });
        return;
      } catch (error) {
        if (attempt >= OPEN_ATTEMPTS || !String(error).includes(INACTIVE_WINDOW_ERROR)) {
          throw error;
        }
        await this.observer.bringToFront();
      }
    }
  }

  async unlockWithMasterPassword(password: string) {
    await this.waitForTestId(MASTER_PASSWORD_INPUT);
    await this.observer.evaluate(submit, {
      input: MASTER_PASSWORD_INPUT,
      value: password,
      button: MASTER_PASSWORD_UNLOCK_BUTTON,
      timed: true,
    });
  }

  /** Enters the email and continues, then submits the master password, which is the timed submit. */
  async logIn(email: string, password: string) {
    await this.waitForTestId(LOGIN_EMAIL_INPUT);
    await this.observer.evaluate(submit, {
      input: LOGIN_EMAIL_INPUT,
      value: email,
      button: LOGIN_CONTINUE_BUTTON,
      timed: false,
    });
    await this.waitForTestId(LOGIN_MASTER_PASSWORD_INPUT);
    await this.observer.evaluate(submit, {
      input: LOGIN_MASTER_PASSWORD_INPUT,
      value: password,
      button: LOGIN_SUBMIT_BUTTON,
      timed: true,
    });
  }

  /** A complete PIN submits itself. */
  async unlockWithPin(pin: string) {
    await this.waitForTestId(PIN_INPUT);
    await this.observer.evaluate(submit, {
      input: PIN_INPUT,
      value: pin,
      button: null,
      timed: true,
    });
  }

  async waitForLockScreen() {
    await this.waitForTestId(LOCK_SCREEN);
  }

  /** Waits for Vault Render Complete, plus the watch after it, then closes the popup. */
  async read(): Promise<ProbeResult> {
    await this.observer.waitForFunction(
      (watchMs) => {
        const { __bitwardenPopup: popup, __bitwardenPerfProbe: probe } = window as any;
        return probe?.readyAt != null && popup.performance.now() - probe.readyAt >= watchMs;
      },
      WATCH_MS,
      { polling: OBSERVER_POLL_MS, timeout: READY_TIMEOUT_MS },
    );

    return this.observer.evaluate(() => {
      const { __bitwardenPopup: popup, __bitwardenPerfProbe: probe } = window as any;
      const measures = (popup.performance as Performance)
        .getEntriesByType("measure")
        .map((entry): [string, number, number] => [entry.name, entry.startTime, entry.duration]);
      popup.close();

      return { ...probe, measures };
    });
  }

  private async waitForTestId(testId: string) {
    await this.observer.waitForFunction(
      (id) =>
        (window as any).__bitwardenPopup?.document.querySelector(`[data-testid="${id}"]`) != null,
      testId,
      { polling: OBSERVER_POLL_MS, timeout: READY_TIMEOUT_MS },
    );
  }
}

/**
 * Runs in the observer. Records when the vault list and its focused search field are both on
 * screen, polling once per popup frame, so a time is the start of the first frame that would
 * paint that state.
 */
async function openWithProbe({
  watchMs,
  focusAttempts,
  focusRetryMs,
}: {
  watchMs: number;
  focusAttempts: number;
  focusRetryMs: number;
}) {
  const { chrome } = globalThis as any;
  // `openPopup` needs a focused window. Other apps can take focus during a run, and the OS
  // can be slow to give it back.
  const { id } = await chrome.windows.getCurrent();
  let requestedAt = 0;
  for (let attempt = 1; ; attempt++) {
    await chrome.windows.update(id, { focused: true });
    requestedAt = performance.timeOrigin + performance.now();
    try {
      await chrome.action.openPopup({ windowId: id });
      break;
    } catch (error) {
      if (attempt >= focusAttempts) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, focusRetryMs));
    }
  }

  const popup = await new Promise<Window & typeof globalThis>((resolve) => {
    const poll = () => {
      const [view] = chrome.extension.getViews({ type: "popup" });
      return view ? resolve(view as Window & typeof globalThis) : setTimeout(poll, 0);
    };
    poll();
  });

  // Matched by `main-thread-trace.ts`. A literal: this function runs serialized in the page.
  popup.console.timeStamp("bw-perf-attach");

  const result = {
    openAt: requestedAt - popup.performance.timeOrigin,
    attachAt: popup.performance.now(),
    loadAt: null as number | null,
    listAt: null as number | null,
    focusAt: null as number | null,
    readyAt: null as number | null,
    readyFrameAt: null as number | null,
    listChanges: [] as number[],
    focusLostAt: null as number | null,
    submitAt: null as number | null,
    longTasks: [] as [number, number][],
    fcpAt: null as number | null,
    lcp: [] as LcpEntry[],
    layoutShifts: [] as [number, number, boolean][],
    sizes: [] as [number, number, number][],
    htmlClass: null as string | null,
    screenAvailHeight: popup.screen.availHeight,
    timeOrigin: popup.performance.timeOrigin,
  };
  Object.assign(window, { __bitwardenPopup: popup, __bitwardenPerfProbe: result });

  // Tag, test id, id and classes only: an element's text can be vault data.
  const describe = (element: Element | null): string | null => {
    if (element == null) {
      return null;
    }
    const testId = element.closest("[data-testid]")?.getAttribute("data-testid");
    const classes = Array.from(element.classList).slice(0, 4).join(".");
    return [
      element.tagName.toLowerCase(),
      element.id ? `#${element.id}` : "",
      classes ? `.${classes}` : "",
      testId ? ` in [data-testid=${testId}]` : "",
    ].join("");
  };

  const observe = (type: string, onEntry: (entry: any) => void) =>
    new popup.PerformanceObserver((list) => list.getEntries().forEach(onEntry)).observe({
      type,
      buffered: true,
    });

  observe("longtask", (entry) => result.longTasks.push([entry.startTime, entry.duration]));
  observe("paint", (entry) => {
    if (entry.name === "first-contentful-paint") {
      result.fcpAt = entry.startTime;
    }
  });
  observe("largest-contentful-paint", (entry) => {
    const rect = entry.element?.getBoundingClientRect();
    result.lcp.push({
      at: entry.startTime,
      size: entry.size,
      element: describe(entry.element),
      rect: rect == null ? null : [rect.x, rect.y, rect.width, rect.height],
    });
  });
  observe("layout-shift", (entry) =>
    result.layoutShifts.push([entry.startTime, entry.value, entry.hadRecentInput]),
  );

  const sampleSize = () => {
    const last = result.sizes[result.sizes.length - 1];
    const { innerWidth: width, innerHeight: height } = popup;
    if (last == null || last[1] !== width || last[2] !== height) {
      result.sizes.push([popup.performance.now(), width, height]);
    }
    result.loadAt ??=
      (popup.performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming)
        ?.loadEventEnd || null;
  };

  const onVault = () => popup.location.hash.startsWith("#/tabs/vault");
  const rowVisible = () =>
    Array.from(popup.document.querySelectorAll('[data-testid="item-name"]')).some(
      (row) => row.getClientRects().length > 0,
    );
  const searchFocused = () =>
    popup.document.activeElement?.matches('input[name="searchText"]') ?? false;
  const topRow = () => {
    const row = Array.from(popup.document.querySelectorAll('[data-testid="item-name"]')).find(
      (candidate) => candidate.getClientRects().length > 0,
    );
    return { row, top: row?.getBoundingClientRect().top };
  };
  let shownRow = { row: undefined as Element | undefined, top: undefined as number | undefined };

  const watch = () => {
    sampleSize();
    const now = popup.performance.now();
    result.readyFrameAt ??= now;
    if (!searchFocused() && result.focusLostAt == null) {
      result.focusLostAt = now;
    }
    const current = topRow();
    if (current.row !== shownRow.row || current.top !== shownRow.top) {
      result.listChanges.push(now);
      shownRow = current;
    }
    if (now - (result.readyAt ?? 0) < watchMs) {
      popup.requestAnimationFrame(watch);
    }
  };

  const check = () => {
    sampleSize();
    const now = popup.performance.now();
    const list = onVault() && rowVisible();
    const focused = onVault() && searchFocused();

    result.listAt ??= list ? now : null;
    result.focusAt ??= focused ? now : null;

    if (list && focused) {
      result.readyAt = now;
      result.htmlClass = popup.document.documentElement.className;
      // Matched by `main-thread-trace.ts`. A literal: this function runs serialized in the page.
      popup.console.timeStamp("bw-perf-ready");
      shownRow = topRow();
      popup.requestAnimationFrame(watch);
      return;
    }

    popup.requestAnimationFrame(check);
  };
  popup.requestAnimationFrame(check);
}

/**
 * Runs in the observer. Types `value` into the popup's `input`, then clicks `button`, if any.
 * A `timed` submit is the one the run is measured from.
 */
function submit({
  input,
  value,
  button,
  timed,
}: {
  input: string;
  value: string;
  button: string | null;
  timed: boolean;
}) {
  const { __bitwardenPopup: popup, __bitwardenPerfProbe: probe } = window as any;
  const field = popup.document.querySelector(`[data-testid="${input}"]`) as HTMLInputElement;

  if (timed) {
    probe.submitAt = popup.performance.now();
    // Matched by `main-thread-trace.ts`. A literal: this function runs serialized in the page.
    popup.console.timeStamp("bw-perf-submit");
  }
  field.value = value;
  field.dispatchEvent(new popup.Event("input", { bubbles: true }));
  if (button != null) {
    (popup.document.querySelector(`[data-testid="${button}"]`) as HTMLElement).click();
  }
}
