import { LockScreen } from "../lock-screen";
import { poll } from "../poll";

import { clickMenuItem, MenuItem } from "./app-menu";

/**
 * Whether locking ends in a process reload. Locking reloads unless something must survive
 * in memory, e.g. an ephemeral PIN.
 */
export const LockOutcome = Object.freeze({
  Reload: "reload",
  NoReload: "noReload",
} as const);
export type LockOutcome = (typeof LockOutcome)[keyof typeof LockOutcome];

// Set on the window, so only the page that existed before the lock still has it.
const RELOAD_MARKER = "e2eBeforeReload";
const RELOAD_TIMEOUT_MS = 60_000;
// Set in the main process when the app asks to crash the renderer, which only a reload does.
const RELOAD_REQUESTED_FLAG = "e2eReloadRequested";

async function markWindow(driver: WebdriverIO.Browser) {
  await driver.execute((marker) => {
    (window as any)[marker] = true;
  }, RELOAD_MARKER);
}

async function isMarked(driver: WebdriverIO.Browser): Promise<boolean> {
  return driver.execute((marker) => (window as any)[marker] === true, RELOAD_MARKER);
}

/**
 * The app reloads its process by crashing the renderer first (WindowMain "reload-process"), and
 * chromedriver reports "tab crashed" for that window from then on, so the session cannot follow.
 * Skipping the crash leaves the app's own plain reload, which wipes the renderer's memory just
 * the same and which the session follows. The request is recorded for {@link wasReloadRequested}.
 */
async function reloadWithoutCrash(driver: WebdriverIO.Browser) {
  await driver.electron.execute((electron, flag) => {
    (globalThis as any)[flag] = false;
    for (const { webContents } of electron.BrowserWindow.getAllWindows()) {
      webContents.forcefullyCrashRenderer = () => {
        (globalThis as any)[flag] = true;
        setImmediate(() => webContents.emit("render-process-gone", {}, { reason: "killed" }));
      };
    }
  }, RELOAD_REQUESTED_FLAG);
}

async function wasReloadRequested(driver: WebdriverIO.Browser): Promise<boolean> {
  return driver.electron.execute(
    (_electron, flag) => (globalThis as any)[flag] === true,
    RELOAD_REQUESTED_FLAG,
  );
}

/**
 * Prepares for the process reload of the next lock, wherever it comes from, e.g. the extension
 * through shared unlock. Call before locking; the returned function resolves once the window
 * has reloaded.
 */
export async function watchReload(driver: WebdriverIO.Browser): Promise<() => Promise<void>> {
  await reloadWithoutCrash(driver);
  await markWindow(driver);

  return async () => {
    await poll(
      async () => ({
        marked: await isMarked(driver),
        state: await driver.execute(() => document.readyState),
      }),
      ({ marked, state }) => !marked && state === "complete",
      { timeout: RELOAD_TIMEOUT_MS, message: "the app window to reload" },
    );
  };
}

/**
 * Locks every account from the app menu, and waits for the lock screen.
 *
 * The caller states the `expected` outcome, because the page cannot tell: the lock screen
 * renders in the old renderer before the reload replaces it, so "lock screen shown" does not
 * mean "no reload is coming".
 */
export async function lockAll(driver: WebdriverIO.Browser, expected: LockOutcome) {
  if (expected === LockOutcome.NoReload) {
    await reloadWithoutCrash(driver);
    await markWindow(driver);
    await clickMenuItem(driver, MenuItem.LockAll);
    await new LockScreen(driver).waitUntilShown();

    if ((await wasReloadRequested(driver)) || !(await isMarked(driver))) {
      throw new Error("Locking reloaded the app, but no reload was expected");
    }
    return;
  }

  // Armed before the click, so the reload cannot be missed.
  const reloaded = await watchReload(driver);
  await clickMenuItem(driver, MenuItem.LockAll);
  await reloaded();
  await new LockScreen(driver).waitUntilShown();
}
