import { By } from "selenium-webdriver";

import type { Account } from "../credentials.ts";
import { byTestId, type PageDriver } from "../page.ts";

export const VAULT_URL = /#\/tabs\//;

const EMAIL_INPUT = byTestId("login-email-input");
const CONTINUE_BUTTON = byTestId("login-continue-button");
const MASTER_PASSWORD_INPUT = byTestId("login-master-password-input");
const SUBMIT_BUTTON = byTestId("login-submit-button");
// A feature flag decides which of the two a fresh install shows before the login page.
const FIRST_RUN_LOG_IN_BUTTON = By.css(
  "#welcome-page_button_log-in, app-intro-carousel > button:last-of-type",
);
const ENVIRONMENT_MENU = By.css('environment-selector button[aria-haspopup="menu"]');
// Self-hosted is the last entry, after the cloud regions.
const SELF_HOSTED_MENU_ITEM = By.xpath('(//button[@role="menuitem"])[last()]');
const BASE_URL_INPUT = By.id("self_hosted_env_settings_form_input_base_url");
const SAVE_ENVIRONMENT_BUTTON = By.css('self-hosted-env-config-dialog button[type="submit"]');
const ANNOUNCEMENT_CLOSE_BUTTON = By.id("new-experience-dialog_button_close");
const ANNOUNCEMENT_TIMEOUT_MS = 5_000;

/** Logs in to `server` from the popup of a fresh install, ending on the vault. */
export async function logIn(page: PageDriver, { email, password, server }: Account): Promise<void> {
  await page.clickUntil(FIRST_RUN_LOG_IN_BUTTON, () => page.isVisible(EMAIL_INPUT));

  await page.clickUntil(ENVIRONMENT_MENU, () => page.isVisible(SELF_HOSTED_MENU_ITEM));
  await page.clickUntil(SELF_HOSTED_MENU_ITEM, () => page.isVisible(BASE_URL_INPUT));
  await page.type(BASE_URL_INPUT, server);
  await page.clickUntil(
    SAVE_ENVIRONMENT_BUTTON,
    async () => !(await page.isPresent(BASE_URL_INPUT)),
  );

  await page.type(EMAIL_INPUT, email);
  await page.clickUntil(CONTINUE_BUTTON, () => page.isVisible(MASTER_PASSWORD_INPUT));
  await page.type(MASTER_PASSWORD_INPUT, password);
  await page.clickUntil(SUBMIT_BUTTON, () => page.isAt(VAULT_URL));

  await dismissAnnouncement(page);
}

/** The "new look" dialog, which not every account gets. */
async function dismissAnnouncement(page: PageDriver): Promise<void> {
  const shown = await page.driver
    .wait(() => page.isVisible(ANNOUNCEMENT_CLOSE_BUTTON), ANNOUNCEMENT_TIMEOUT_MS)
    .catch(() => false);
  if (shown) {
    await page.clickUntil(
      ANNOUNCEMENT_CLOSE_BUTTON,
      async () => !(await page.isPresent(ANNOUNCEMENT_CLOSE_BUTTON)),
    );
  }
}
