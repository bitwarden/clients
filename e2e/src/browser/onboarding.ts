import { dismissVisibleDialogs } from "../web/onboarding";

const ELEMENT_ACTIONS = ["click", "doubleClick", "setValue", "addValue", "clearValue"] as const;
const BROWSER_ACTIONS = ["keys"] as const;

const covered = new WeakSet<WebdriverIO.Browser>();

/**
 * Dismisses onboarding dialogs before every action on `driver`, for as long as it lives, so one
 * that opens late or again, e.g. after a popup reload, never covers the page. Once per driver.
 */
export function dismissOnboardingBeforeActions(driver: WebdriverIO.Browser) {
  if (covered.has(driver)) {
    return;
  }
  covered.add(driver);

  const dismissFirst = async function (
    original: (...args: unknown[]) => Promise<unknown>,
    ...args: unknown[]
  ) {
    // A closed window or a page mid-navigation fails here; the action reports its own error.
    await dismissVisibleDialogs(driver).catch((): void => undefined);
    return original(...args);
  };

  for (const action of ELEMENT_ACTIONS) {
    driver.overwriteCommand(action, dismissFirst as never, true);
  }
  for (const action of BROWSER_ACTIONS) {
    driver.overwriteCommand(action, dismissFirst as never);
  }
}
