import { readFileSync } from "node:fs";
import { join } from "node:path";

import { BrowserContext, Page } from "@playwright/test";

import {
  LOCK_SCREEN,
  MASTER_PASSWORD_INPUT,
  MASTER_PASSWORD_UNLOCK_BUTTON,
  PIN_INPUT,
} from "../lock-screen";
import { BROWSER_BUILD_DIR } from "../paths";

import { popupUrl } from "./fixtures";
import { CPU_THROTTLE, ProbeResult } from "./performance";

// Long enough to catch a re-render or a dialog that takes focus away just after the list shows.
const FOCUS_WATCH_MS = 1_000;
const READY_TIMEOUT_MS = 60_000;
// Slow enough that the observer's own polling barely competes with the popup, which shares its thread.
const OBSERVER_POLL_MS = 100;
const FOCUS_ATTEMPTS = 20;
const FOCUS_RETRY_MS = 250;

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

  /** Opens the popup, as a toolbar click would, and starts the probe in it. */
  async open() {
    await this.observer.evaluate(openWithProbe, {
      focusWatchMs: FOCUS_WATCH_MS,
      focusAttempts: FOCUS_ATTEMPTS,
      focusRetryMs: FOCUS_RETRY_MS,
    });
  }

  async unlockWithMasterPassword(password: string) {
    await this.waitForTestId(MASTER_PASSWORD_INPUT);
    await this.observer.evaluate(submit, {
      input: MASTER_PASSWORD_INPUT,
      value: password,
      button: MASTER_PASSWORD_UNLOCK_BUTTON,
    });
  }

  /** A complete PIN submits itself. */
  async unlockWithPin(pin: string) {
    await this.waitForTestId(PIN_INPUT);
    await this.observer.evaluate(submit, { input: PIN_INPUT, value: pin, button: null });
  }

  async waitForLockScreen() {
    await this.waitForTestId(LOCK_SCREEN);
  }

  /** Waits for Vault Render Complete, plus the focus watch after it, then closes the popup. */
  async read(): Promise<ProbeResult> {
    await this.observer.waitForFunction(
      (focusWatchMs) => {
        const { __bitwardenPopup: popup, __bitwardenPerfProbe: probe } = window as any;
        return probe?.readyAt != null && popup.performance.now() - probe.readyAt >= focusWatchMs;
      },
      FOCUS_WATCH_MS,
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
  focusWatchMs,
  focusAttempts,
  focusRetryMs,
}: {
  focusWatchMs: number;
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

  const result = {
    openAt: requestedAt - popup.performance.timeOrigin,
    listAt: null as number | null,
    focusAt: null as number | null,
    readyAt: null as number | null,
    focusLostAt: null as number | null,
    submitAt: null as number | null,
    longTasks: [] as [number, number][],
    timeOrigin: popup.performance.timeOrigin,
  };
  Object.assign(window, { __bitwardenPopup: popup, __bitwardenPerfProbe: result });

  new popup.PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      result.longTasks.push([entry.startTime, entry.duration]);
    }
  }).observe({ type: "longtask", buffered: true });

  const onVault = () => popup.location.hash.startsWith("#/tabs/vault");
  const rowVisible = () =>
    Array.from(popup.document.querySelectorAll('[data-testid="item-name"]')).some(
      (row) => row.getClientRects().length > 0,
    );
  const searchFocused = () =>
    popup.document.activeElement?.matches('input[name="searchText"]') ?? false;

  const watchFocus = () => {
    if (!searchFocused() && result.focusLostAt == null) {
      result.focusLostAt = popup.performance.now();
    }
    if (popup.performance.now() - (result.readyAt ?? 0) < focusWatchMs) {
      popup.requestAnimationFrame(watchFocus);
    }
  };

  const check = () => {
    const now = popup.performance.now();
    const list = onVault() && rowVisible();
    const focused = onVault() && searchFocused();

    result.listAt ??= list ? now : null;
    result.focusAt ??= focused ? now : null;

    if (list && focused) {
      result.readyAt = now;
      popup.requestAnimationFrame(watchFocus);
      return;
    }

    popup.requestAnimationFrame(check);
  };
  popup.requestAnimationFrame(check);
}

/** Runs in the observer. Types `value` into the popup's `input`, then clicks `button`, if any. */
function submit({ input, value, button }: { input: string; value: string; button: string | null }) {
  const { __bitwardenPopup: popup, __bitwardenPerfProbe: probe } = window as any;
  const field = popup.document.querySelector(`[data-testid="${input}"]`) as HTMLInputElement;

  probe.submitAt = popup.performance.now();
  field.value = value;
  field.dispatchEvent(new popup.Event("input", { bubbles: true }));
  if (button != null) {
    (popup.document.querySelector(`[data-testid="${button}"]`) as HTMLElement).click();
  }
}
