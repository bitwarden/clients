import { expect } from "@wdio/globals";

import { setChecked } from "../interactions";
import { byTestId } from "../selectors";

import { clickMenuItem, MenuItem } from "./app-menu";
import { Biometrics } from "./biometrics";

const SETTINGS_DIALOG = "settings-dialog";
const BIOMETRIC_CHECKBOX = "settings-biometric-checkbox";
const PIN_CHECKBOX = "settings-pin-checkbox";
const SET_PIN_DIALOG = "set-pin-dialog";
const SET_PIN_INPUT = "set-pin-input";
const SET_PIN_ON_RESTART_CHECKBOX = "set-pin-require-master-password-checkbox";
const SET_PIN_SUBMIT_BUTTON = "set-pin-submit-button";
const SSH_AGENT_CHECKBOX = "settings-ssh-agent-checkbox";
// The tab holding settings shared by every account ("appPreferences").
const APP_SETTINGS_TAB = '//*[@role="tab"][contains(., "App settings (all accounts)")]';

/**
 * Turns on unlock with PIN from the settings dialog, leaving "lock with master password on
 * restart" on. That makes the PIN ephemeral (after-first-unlock): it lives in renderer
 * memory only, and is lost when the renderer reloads.
 */
export async function enableEphemeralPin(driver: WebdriverIO.Browser, pin: string) {
  const settings = new DesktopSettings(driver);
  await settings.open();

  const setPin = await settings.openSetPinDialog(pin);
  await expect(byTestId(setPin, SET_PIN_ON_RESTART_CHECKBOX)).toBeSelected();
  await byTestId(setPin, SET_PIN_SUBMIT_BUTTON).click();
  await expect(setPin).not.toExist();

  await settings.close();
}

/** Drives the desktop settings dialog (apps/desktop/src/app/accounts/settings-dialog.component). */
export class DesktopSettings {
  constructor(private driver: WebdriverIO.Browser) {}

  async open() {
    await clickMenuItem(this.driver, MenuItem.Settings);
    await expect(this.dialog).toBeDisplayed();
  }

  async close() {
    await this.driver.keys(["Escape"]);
    await expect(this.dialog).not.toExist();
  }

  /** Enrolling stores the key with the fake right away; it raises no prompt to approve. */
  async enableBiometrics(biometrics: Biometrics) {
    await setChecked(byTestId(this.dialog, BIOMETRIC_CHECKBOX), true);
    await biometrics.waitUntilEnrolled();
  }

  /** Sets a PIN that survives an app restart, through the set-PIN dialog stacked on settings. */
  async setPin(pin: string) {
    const setPin = await this.openSetPinDialog(pin);
    await setChecked(byTestId(setPin, SET_PIN_ON_RESTART_CHECKBOX), false);
    await byTestId(setPin, SET_PIN_SUBMIT_BUTTON).click();

    await expect(setPin).not.toExist();
    await expect(byTestId(this.dialog, PIN_CHECKBOX)).toBeSelected();
  }

  /** Starts the SSH agent, which then serves the vault's SSH keys on its socket. */
  async enableSshAgent() {
    await this.dialog.$(APP_SETTINGS_TAB).click();
    await setChecked(byTestId(this.dialog, SSH_AGENT_CHECKBOX), true);
  }

  /**
   * Ticks "Unlock with PIN", which opens the set-PIN dialog on top of the settings dialog, and
   * enters `pin`. The box itself stays unchecked until that dialog is submitted.
   */
  async openSetPinDialog(pin: string) {
    await byTestId(this.dialog, PIN_CHECKBOX).click();

    const setPin = byTestId(this.driver, SET_PIN_DIALOG);
    await expect(setPin).toBeDisplayed();
    await byTestId(setPin, SET_PIN_INPUT).setValue(pin);
    return setPin;
  }

  private get dialog() {
    return byTestId(this.driver, SETTINGS_DIALOG);
  }
}
