import { expect } from "@wdio/globals";

import { setChecked } from "../interactions";
import { byAnyTestId, byTestId, DIALOG, xpathLiteral } from "../selectors";

/** Settings page that hosts the "Log in with passkey" section. */
const SETTINGS_URL = "/#/settings/security/password";

const MASTER_PASSWORD_INPUT = "user-verification-master-password-input";
const ENABLE_BUTTON = "passkey-enable-button";
const NEW_PASSKEY_BUTTON = "passkey-new-button";
const ROW = "passkey-row";
const NAME_CELL = "passkey-name";
const USED_FOR_ENCRYPTION_LABEL = "passkey-used-for-encryption";
const REMOVE_BUTTON = "passkey-remove-button";
const LIMIT_REACHED_INFO = "passkey-limit-reached";
const CREATE_NAME_INPUT = "create-passkey-name-input";
const CREATE_ENCRYPTION_CHECKBOX = "create-passkey-encryption-checkbox";
const CREATE_SUBMIT_BUTTON = "create-passkey-submit-button";
const DELETE_SUBMIT_BUTTON = "delete-passkey-submit-button";

/**
 * Drives the web vault's passkey login settings
 * (apps/web/src/app/auth/settings/webauthn-login-settings).
 */
export class PasskeySettingsPage {
  constructor(private driver: WebdriverIO.Browser) {}

  async open() {
    await this.driver.url(SETTINGS_URL);

    // At the passkey cap the add button is hidden; wait on the cap notice too, so `removeAll` can still run.
    await expect(
      byAnyTestId(this.driver, ENABLE_BUTTON, NEW_PASSKEY_BUTTON, LIMIT_REACHED_INFO),
    ).toBeDisplayed();
  }

  /**
   * Registers a passkey with PRF turned on, so it can decrypt the vault on login.
   * Needs an authenticator that supports PRF, else the encryption checkbox never shows.
   */
  async addWithPrf(name: string, masterPassword: string) {
    await byAnyTestId(this.driver, ENABLE_BUTTON, NEW_PASSKEY_BUTTON).click();

    const dialog = this.driver.$(DIALOG);
    await byTestId(dialog, MASTER_PASSWORD_INPUT).setValue(masterPassword);
    await byTestId(dialog, CREATE_SUBMIT_BUTTON).click();

    // The credential is created right after verification; naming comes next.
    const nameInput = byTestId(dialog, CREATE_NAME_INPUT);
    await expect(nameInput).toBeDisplayed();
    await nameInput.setValue(name);

    await setChecked(byTestId(dialog, CREATE_ENCRYPTION_CHECKBOX), true);
    await byTestId(dialog, CREATE_SUBMIT_BUTTON).click();

    await expect(dialog).not.toBeDisplayed();
    await expect(
      byTestId(this.driver.$(rowXpath(name)), USED_FOR_ENCRYPTION_LABEL),
    ).toBeDisplayed();
  }

  /** Removes every passkey called `name`, e.g. leftovers of an aborted run. */
  async removeAll(name: string, masterPassword: string) {
    while ((await this.removeButtons(name).length) > 0) {
      const rows = await this.removeButtons(name).length;
      await this.removeButtons(name)[0].click();

      const dialog = this.driver.$(DIALOG);
      await byTestId(dialog, MASTER_PASSWORD_INPUT).setValue(masterPassword);
      await byTestId(dialog, DELETE_SUBMIT_BUTTON).click();

      await expect(dialog).not.toBeDisplayed();
      await expect(this.removeButtons(name)).toBeElementsArrayOfSize(rows - 1);
    }
  }

  private removeButtons(name: string) {
    return this.driver.$$(`${rowXpath(name)}//*[@data-testid="${REMOVE_BUTTON}"]`);
  }
}

/** Rows whose name is exactly `name`; "e2e-prf" must not match "e2e-prf-2". */
function rowXpath(name: string): string {
  return `//*[@data-testid="${ROW}"][.//*[@data-testid="${NAME_CELL}"][normalize-space(.)=${xpathLiteral(name)}]]`;
}
