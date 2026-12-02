import { expect } from "@wdio/globals";

import { Account, account } from "./credentials";
import { clickWhenReady } from "./interactions";
import { waitForUrl } from "./poll";
import { byTestId } from "./selectors";
import { SETUP_EXTENSION_URL, skipExtensionSetup, skipOnboardingDialogs } from "./web/onboarding";

// Desktop and browser share a button-triggered selector that offers self-hosted. Web's
// selector is a link that only switches region, since its server is baked into the build.
const ENV_MENU_TRIGGER = 'environment-selector button[aria-haspopup="menu"]';
// Case-insensitive: the clients capitalize it differently.
const SELF_HOSTED_MENU_ITEM =
  '//*[@role="menuitem"][contains(translate(., "SELFHOTD", "selfhotd"), "self-hosted")]';
const BASE_URL_INPUT = "#self_hosted_env_settings_form_input_base_url";
const SAVE_BUTTON = "button=Save";

const MENU_OPEN_TIMEOUT_MS = 2_000;

const EMAIL_INPUT = "login-email-input";
const CONTINUE_BUTTON = "login-continue-button";
const MASTER_PASSWORD_INPUT = "login-master-password-input";
const SUBMIT_BUTTON = "login-submit-button";
const PASSKEY_BUTTON = "login-with-passkey-button";

// Web lands on the vault, or on the extension pitch until it is dismissed once.
const WEB_POST_LOGIN_URL = new RegExp(`#\\/vault|${SETUP_EXTENSION_URL.source}`);
const WEB_POST_LOGIN_TIMEOUT_MS = 60_000;

/** Logs in to the web vault and skips onboarding, leaving the browser on the vault. */
export async function logInToWebVault(
  driver: WebdriverIO.Browser,
  targetAccount: Account = account(),
) {
  await driver.url("/");
  await new LoginPage(driver).logIn(targetAccount);
  await waitForUrl(driver, WEB_POST_LOGIN_URL, { timeout: WEB_POST_LOGIN_TIMEOUT_MS });
  await skipExtensionSetup(driver);
  await skipOnboardingDialogs(driver);
}

/**
 * Drives the login screen of any client — the email/password pages are the same
 * shared components (libs/auth/src/angular/login) everywhere.
 */
export class LoginPage {
  constructor(private driver: WebdriverIO.Browser) {}

  async logIn(targetAccount: Account = account()) {
    // Wait for the page before probing for the selector, which renders alongside it.
    const email = byTestId(this.driver, EMAIL_INPUT);
    await expect(email).toBeDisplayed();

    // On desktop and browser, the self-hosted server is not the default; switch to it if needed.
    if ((await this.driver.$$(ENV_MENU_TRIGGER).length) > 0) {
      await this.useSelfHostedServer(targetAccount.server);
    }

    await email.setValue(targetAccount.email);
    await byTestId(this.driver, CONTINUE_BUTTON).click();

    const password = this.masterPasswordInput;
    await expect(password).toBeDisplayed();
    await password.setValue(targetAccount.password);

    await byTestId(this.driver, SUBMIT_BUTTON).click();
  }

  get masterPasswordInput() {
    return byTestId(this.driver, MASTER_PASSWORD_INPUT);
  }

  /** Starts a passkey login; an authenticator must be ready to answer the assertion. */
  async logInWithPasskey() {
    await byTestId(this.driver, PASSKEY_BUTTON).click();
  }

  /** Vault route the client lands on once the master password is accepted. */
  async waitForVault(vaultUrl: RegExp) {
    await waitForUrl(this.driver, vaultUrl, { timeout: 60_000 });
  }

  private async useSelfHostedServer(baseUrl: string) {
    await this.openEnvironmentMenu();
    await clickWhenReady(this.driver.$(SELF_HOSTED_MENU_ITEM));

    const input = this.driver.$(BASE_URL_INPUT);
    await expect(input).toBeDisplayed();
    await input.setValue(baseUrl);

    await clickWhenReady(this.driver.$(SAVE_BUTTON));
    await expect(input).not.toBeDisplayed();
  }

  /** A click on the trigger while the popup is still settling can be dropped, so click again. */
  private async openEnvironmentMenu() {
    const item = this.driver.$(SELF_HOSTED_MENU_ITEM);
    await this.driver.waitUntil(
      async () => {
        await clickWhenReady(this.driver.$(ENV_MENU_TRIGGER));
        return item.waitForDisplayed({ timeout: MENU_OPEN_TIMEOUT_MS }).then(
          () => true,
          () => false,
        );
      },
      { timeoutMsg: "The environment menu never opened." },
    );
  }
}
