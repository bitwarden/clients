import { execFileSync } from "node:child_process";

import type { WebDriver } from "selenium-webdriver";

const FOCUS_TIMEOUT_MS = 3_000;

/** Brings Safari to the front if needed. It ignores WebDriver's clicks while in the background. */
export async function ensureFocus(driver: WebDriver): Promise<void> {
  if (await hasFocus(driver)) {
    return;
  }

  // Selects the automation window, in case another Safari window is in front of it.
  await driver.switchTo().window(await driver.getWindowHandle());
  execFileSync("open", ["-a", "Safari"]);
  await driver.wait(
    () => hasFocus(driver),
    FOCUS_TIMEOUT_MS,
    "Safari did not get the focus. Leave the Mac alone while the suite runs.",
  );
}

function hasFocus(driver: WebDriver): Promise<boolean> {
  return driver.executeScript<boolean>("return document.hasFocus()");
}
