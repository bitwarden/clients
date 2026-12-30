import { expect, Page } from "@playwright/test";

import { Account, account } from "./credentials";
import { SETUP_EXTENSION_URL, skipExtensionSetup, skipOnboardingDialogs } from "./web/onboarding";

// Desktop and browser share a button-triggered selector that offers self-hosted. Web's
// selector is a link that only switches region, since its server is baked into the build.
const ENV_MENU_TRIGGER = 'environment-selector button[aria-haspopup="menu"]';
const SELF_HOSTED_MENU_ITEM = /self-hosted/i;
const BASE_URL_INPUT = "#self_hosted_env_settings_form_input_base_url";

const EMAIL_INPUT = "login-email-input";
const CREATE_ACCOUNT_LINK = "login-create-account-link";

// Web lands on the vault, or on the extension pitch until it is dismissed once.
const WEB_POST_LOGIN_URL = new RegExp(`#\\/vault|${SETUP_EXTENSION_URL.source}`);
const WEB_POST_LOGIN_TIMEOUT_MS = 60_000;

/** Opens the web vault's login page, once the web vault has attached its automation driver. */
export async function openLoginPage(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.getByTestId("login-email-input")).toBeVisible();
}

/**
 * Logs in to the web vault and skips onboarding, leaving the page on the vault.
 *
 * @param beforeLogIn - Runs on the login page after it loads. Use it for a setting that a page
 *   load resets, such as the SDK encrypted migrator's.
 */
export async function logInToWebVault(
  page: Page,
  targetAccount: Account = account(),
  { beforeLogIn }: { beforeLogIn?: (page: Page) => Promise<void> } = {},
): Promise<void> {
  await skipOnboardingDialogs(page);
  await openLoginPage(page);
  await beforeLogIn?.(page);
  await new LoginPage(page).logIn(targetAccount);
  await page.waitForURL(WEB_POST_LOGIN_URL, { timeout: WEB_POST_LOGIN_TIMEOUT_MS });
  await skipExtensionSetup(page);
}

/**
 * Drives the login screen of any client — the email/password pages are the same
 * shared components (libs/auth/src/angular/login) everywhere.
 */
export class LoginPage {
  constructor(private page: Page) {}

  async logIn(targetAccount: Account = account()) {
    const email = this.page.getByTestId(EMAIL_INPUT);
    await this.selectServer(targetAccount.server);

    await email.fill(targetAccount.email);
    await this.page.getByTestId("login-continue-button").click();

    const password = this.page.getByTestId("login-master-password-input");
    await expect(password).toBeVisible();
    await password.fill(targetAccount.password);

    await this.page.getByTestId("login-submit-button").click();
  }

  /**
   * Points desktop and browser at the self-hosted server, which is not their default. Web's
   * server is baked into its build, so web has nothing to select. Call it on the login page.
   */
  async selectServer(baseUrl: string) {
    // Wait for the page before probing for the selector, which renders alongside it.
    await expect(this.page.getByTestId(EMAIL_INPUT)).toBeVisible();

    if ((await this.page.locator(ENV_MENU_TRIGGER).count()) > 0) {
      await this.useSelfHostedServer(baseUrl);
    }
  }

  /** Follows the login page's link to registration. */
  async createAccount() {
    await this.page.getByTestId(CREATE_ACCOUNT_LINK).click();
  }

  /** Starts a passkey login; an authenticator must be ready to answer the assertion. */
  async logInWithPasskey() {
    await this.page.getByTestId("login-with-passkey-button").click();
  }

  /** Vault route the client lands on once the master password is accepted. */
  async waitForVault(vaultUrl: RegExp) {
    await this.page.waitForURL(vaultUrl, { timeout: 60_000 });
  }

  private async useSelfHostedServer(baseUrl: string) {
    await this.page.locator(ENV_MENU_TRIGGER).click();
    await this.page.getByRole("menuitem", { name: SELF_HOSTED_MENU_ITEM }).click();

    const input = this.page.locator(BASE_URL_INPUT);
    await expect(input).toBeVisible();
    await input.fill(baseUrl);

    await this.page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(input).toBeHidden();
  }
}
