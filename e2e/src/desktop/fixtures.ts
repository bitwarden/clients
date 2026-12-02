import { browser } from "@wdio/globals";

import { poll } from "../poll";
import { DIALOG } from "../selectors";
import { skipOnboardingDialogs } from "../web/onboarding";

const WINDOW_TIMEOUT_MS = 60_000;
const DEVTOOLS_URL_PREFIX = "devtools://";

// On a narrow window the side nav opens as a modal overlay (libs/components side-nav).
const SIDE_NAV_OVERLAY = `${DIALOG}[aria-label="Side navigation"]`;

/**
 * Closes the side nav if it is open as an overlay. Dismissing the new look dialog opens it
 * (vault-v3), and it then covers the vault and matches every dialog selector.
 */
export async function closeSideNavOverlay(driver: WebdriverIO.Browser) {
  if (await driver.$(SIDE_NAV_OVERLAY).isDisplayed()) {
    await driver.keys(["Escape"]);
  }
}

/** Clears what opens over the vault on its own, e.g. "Bitwarden has a new look" after login. */
export async function dismissVaultOverlays(driver: WebdriverIO.Browser) {
  await skipOnboardingDialogs(driver);
  await closeSideNavOverlay(driver);
}

/**
 * A dev build opens DevTools in a window of its own, and the session may start on that one.
 * Moves it to the app window, which is the only one not served from `devtools://`.
 */
async function focusAppWindow(driver: WebdriverIO.Browser) {
  for (const handle of await driver.getWindowHandles()) {
    await driver.switchToWindow(handle);
    if (!(await driver.getUrl()).startsWith(DEVTOOLS_URL_PREFIX)) {
      return;
    }
  }
  throw new Error("The app has no window besides DevTools");
}

/**
 * Registers the hook that waits for the app window before the suite's first test. `driver` is the
 * session's browser, or the multiremote instance running the app.
 *
 * The service starts one app per spec file, with the app data wiped (see wdio.desktop.conf.ts),
 * so tests in a file share one signed-in state. `reloadSession()` cannot give each test a fresh
 * app: it starts the app again but leaves the service's main process bridge pointing at the old one.
 */
export function useDesktop({ driver = browser }: { driver?: WebdriverIO.Browser } = {}): void {
  before(async () => {
    await poll(
      async () => {
        await focusAppWindow(driver);
        return driver.execute(
          () =>
            document.readyState === "complete" && (window as any).bitwardenAutomationDriver != null,
        );
      },
      (ready) => ready,
      { timeout: WINDOW_TIMEOUT_MS, message: "the app window and its automation driver to load" },
    );
    await dismissVaultOverlays(driver);
  });
}
