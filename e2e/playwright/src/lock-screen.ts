import { expect, Locator, Page } from "@playwright/test";

/** Route of the lock screen in every client. */
export const LOCK_URL = /#\/lock/;

// Host of the shared lock screen (libs/key-management-ui), whatever the unlock method.
const LOCK_SCREEN = "lock-screen";
const MASTER_PASSWORD_INPUT = "lock-master-password-input";
const MASTER_PASSWORD_UNLOCK_BUTTON = "lock-master-password-unlock-button";
const PIN_INPUT = "lock-pin-input";
const BIOMETRIC_UNLOCK_BUTTON = "lock-biometric-unlock-button";
const BIOMETRIC_SWAP_BUTTON = "lock-biometric-swap-button";
const LOG_OUT_BUTTON = "lock-log-out-button";
const UNLOCK_TIMEOUT_MS = 60_000;

export class LockScreen {
  constructor(private page: Page) {}

  /** Not keyed on the master password field: users without one unlock another way. */
  async waitUntilShown() {
    await expect(this.page.getByTestId(LOCK_SCREEN)).toBeAttached({
      timeout: UNLOCK_TIMEOUT_MS,
    });
  }

  async unlockWithMasterPassword(password: string) {
    await this.page.getByTestId(MASTER_PASSWORD_INPUT).fill(password);
    await this.page.getByTestId(MASTER_PASSWORD_UNLOCK_BUTTON).click();
    await this.waitUntilGone();
  }

  /** Shown by default whenever the user can unlock with a PIN and has no biometrics. */
  get pinInput(): Locator {
    return this.page.getByTestId(PIN_INPUT);
  }

  /**
   * Types the PIN key by key, without pressing Unlock or Enter: a complete PIN submits itself.
   * Clicking Unlock as well would race that submit, which unlocks and removes the button.
   */
  async unlockWithPin(pin: string) {
    await this.pinInput.pressSequentially(pin);
    await this.waitUntilGone();
  }

  /**
   * Biometrics is the default option once available. `approve` answers the prompt the click
   * raises, e.g. `() => biometrics.approveNext(BiometricRequestType.Unlock)`.
   */
  async unlockWithBiometrics(approve: () => Promise<void>) {
    const unlock = this.biometricUnlockButton();
    await expect(unlock).toBeEnabled({ timeout: UNLOCK_TIMEOUT_MS });
    await unlock.click();
    await approve();
    await this.waitUntilGone();
  }

  /** Main button of the biometric option, the default one when biometrics are available. */
  biometricUnlockButton() {
    return this.page.getByTestId(BIOMETRIC_UNLOCK_BUTTON);
  }

  /** "Unlock with biometrics" on the master password and PIN options, which swaps to biometrics. */
  biometricSwapButton() {
    return this.page.getByTestId(BIOMETRIC_SWAP_BUTTON);
  }

  /**
   * Logs out from under the unlock options, and accepts the confirmation that opens. The
   * confirmation carries no test ids; its accept button is its first. Does not wait for the
   * result, since desktop reloads on logout.
   */
  async logOut() {
    await this.page.getByTestId(LOG_OUT_BUTTON).click();
    await this.page.getByRole("dialog").getByRole("button").first().click();
  }

  /** Unlocking navigates away, which removes the lock screen. */
  async waitUntilGone() {
    await expect(this.page.getByTestId(LOCK_SCREEN)).not.toBeAttached({
      timeout: UNLOCK_TIMEOUT_MS,
    });
  }
}
