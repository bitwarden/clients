import { expect } from "@wdio/globals";

import { setChecked } from "../interactions";
import { byTestId } from "../selectors";

import { EXTENSION_VAULT_ROUTE } from "./vault";

// AuthExtensionRoute.AccountSecurity (apps/browser/src/auth/popup/constants).
const ACCOUNT_SECURITY_ROUTE = "#/account-security";
const PIN_EPHEMERAL_CHECKBOX = "input#pinEphemeral";

const PIN_CHECKBOX = "account-security-pin-checkbox";
const DESKTOP_SYNC_CHECKBOX = "account-security-desktop-sync-checkbox";
const SET_PIN_DIALOG = "set-pin-dialog";
const SET_PIN_INPUT = "set-pin-input";
const SET_PIN_ON_RESTART_CHECKBOX = "set-pin-require-master-password-checkbox";
const SET_PIN_SUBMIT_BUTTON = "set-pin-submit-button";

/**
 * Turns on unlock with PIN from the popup's account security page, leaving "require master
 * password on browser restart" on. That makes the PIN ephemeral (after-first-unlock): it
 * lives in memory only, and is lost when the extension restarts.
 */
export async function enableEphemeralPin(driver: WebdriverIO.Browser, pin: string) {
  await navigate(driver, ACCOUNT_SECURITY_ROUTE);
  const pinCheckbox = byTestId(driver, PIN_CHECKBOX);
  await expect(pinCheckbox).toBeDisplayed();
  // Not setChecked(): the box stays unchecked until the set-PIN dialog it opens is submitted.
  await pinCheckbox.click();

  const dialog = byTestId(driver, SET_PIN_DIALOG);
  await expect(dialog).toBeDisplayed();
  await byTestId(dialog, SET_PIN_INPUT).setValue(pin);
  await byTestId(dialog, SET_PIN_SUBMIT_BUTTON).click();
  await expect(dialog).not.toBeDisplayed();

  await expect(driver.$(PIN_EPHEMERAL_CHECKBOX)).toBeSelected();

  // Back to a page with the account switcher in its header.
  await navigate(driver, EXTENSION_VAULT_ROUTE);
}

/** Hash routing: changing the hash navigates in place, without restarting the popup. */
async function navigate(driver: WebdriverIO.Browser, route: string) {
  await driver.execute((hash) => {
    window.location.hash = hash;
  }, route);
}

/**
 * Drives Settings → Account security of the extension popup
 * (apps/browser/src/auth/popup/settings/account-security.component).
 */
export class AccountSecurityPage {
  constructor(private driver: WebdriverIO.Browser) {}

  /** `popupUrl` is the popup's own URL, see `ExtensionHandle` in ./fixtures. */
  async open(popupUrl: string) {
    await this.driver.url(`${popupUrl}${ACCOUNT_SECURITY_ROUTE}`);
    await expect(byTestId(this.driver, PIN_CHECKBOX)).toBeDisplayed();
  }

  /**
   * Sets a PIN that survives a browser restart, so the extension's own reload on lock keeps it.
   * Opens the set-PIN dialog (apps/browser/src/auth/popup/components/set-pin.component).
   */
  async setPin(pin: string) {
    await byTestId(this.driver, PIN_CHECKBOX).click();

    const dialog = byTestId(this.driver, SET_PIN_DIALOG);
    await expect(dialog).toBeDisplayed();
    await byTestId(dialog, SET_PIN_INPUT).setValue(pin);
    await setChecked(byTestId(dialog, SET_PIN_ON_RESTART_CHECKBOX), false);
    await byTestId(dialog, SET_PIN_SUBMIT_BUTTON).click();

    await expect(dialog).not.toBeDisplayed();
    await expect(byTestId(this.driver, PIN_CHECKBOX)).toBeSelected();
  }

  /**
   * Needs the nativeMessaging permission already granted; otherwise the popup pops out to
   * request it, which a test cannot answer.
   */
  async enableDesktopSync() {
    const checkbox = byTestId(this.driver, DESKTOP_SYNC_CHECKBOX);
    await setChecked(checkbox, true);
    await expect(checkbox).toBeSelected();
  }
}
