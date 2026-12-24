import { By } from "selenium-webdriver";

import type { PageDriver } from "../page.ts";

const ACCOUNT_SECURITY_ROUTE = "#/account-security";

const TIMEOUT_SELECT = By.css("bit-session-timeout-input ng-select");
// Immediately is the first entry.
const IMMEDIATELY_OPTION = By.css("ng-dropdown-panel .ng-option:first-child");

/** Sets the session timeout to "Immediately", which acts after 10 seconds without activity. */
export async function setImmediateSessionTimeout(page: PageDriver): Promise<void> {
  await page.navigate(ACCOUNT_SECURITY_ROUTE);
  await page.clickUntil(TIMEOUT_SELECT, () => page.isVisible(IMMEDIATELY_OPTION));
  await page.clickUntil(
    IMMEDIATELY_OPTION,
    async () => !(await page.isPresent(IMMEDIATELY_OPTION)),
  );
}
