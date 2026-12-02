import { expect } from "@wdio/globals";

import { byTestId } from "./selectors";

// Host of the shared lock screen (libs/key-management-ui), whatever the unlock method.
const LOCK_SCREEN = "lock-screen";
const MASTER_PASSWORD_INPUT = "lock-master-password-input";
const MASTER_PASSWORD_UNLOCK_BUTTON = "lock-master-password-unlock-button";
const PIN_INPUT = "lock-pin-input";
const BIOMETRIC_UNLOCK_BUTTON = "lock-biometric-unlock-button";
const BIOMETRIC_SWAP_BUTTON = "lock-biometric-swap-button";
const UNLOCK_WITH_PASSKEY_BUTTON = "unlock-with-passkey-button";
const UNLOCK_TIMEOUT_MS = 60_000;

export class LockScreen {
  constructor(private driver: WebdriverIO.Browser) {}

  /** Not keyed on the master password field: users without one unlock another way. */
  async waitUntilShown() {
    await expect(byTestId(this.driver, LOCK_SCREEN)).toExist({ wait: UNLOCK_TIMEOUT_MS });
  }

  /** Whether it shows now, without waiting for it. */
  async isShown() {
    return byTestId(this.driver, LOCK_SCREEN).isExisting();
  }

  async unlockWithMasterPassword(password: string) {
    await byTestId(this.driver, MASTER_PASSWORD_INPUT).setValue(password);
    await byTestId(this.driver, MASTER_PASSWORD_UNLOCK_BUTTON).click();
    await this.waitUntilGone();
  }

  /** Shown by default whenever the user can unlock with a PIN and has no biometrics. */
  get pinInput() {
    return byTestId(this.driver, PIN_INPUT);
  }

  /**
   * Types the PIN key by key, without pressing Unlock or Enter: a complete PIN submits itself.
   * Clicking Unlock as well would race that submit, which unlocks and removes the button.
   */
  async unlockWithPin(pin: string) {
    await this.pinInput.click();
    await this.driver.keys([...pin]);
    await this.waitUntilGone();
  }

  /**
   * Biometrics is the default option once available. `approve` answers the prompt the click
   * raises, e.g. `() => biometrics.approveNext(BiometricRequestType.Unlock)`.
   */
  async unlockWithBiometrics(approve: () => Promise<void>) {
    const unlock = this.biometricUnlockButton();
    // `bitButton` disables through `aria-disabled`, which `toBeEnabled` ignores.
    await expect(unlock).not.toHaveAttribute("aria-disabled", "true", { wait: UNLOCK_TIMEOUT_MS });
    await unlock.click();
    await approve();
    await this.waitUntilGone();
  }

  /** Main button of the biometric option, the default one when biometrics are available. */
  biometricUnlockButton() {
    return byTestId(this.driver, BIOMETRIC_UNLOCK_BUTTON);
  }

  /** "Unlock with biometrics" on the master password and PIN options, which swaps to biometrics. */
  biometricSwapButton() {
    return byTestId(this.driver, BIOMETRIC_SWAP_BUTTON);
  }

  unlockWithPasskey() {
    return byTestId(this.driver, UNLOCK_WITH_PASSKEY_BUTTON);
  }

  /** Unlocking navigates away, which removes the lock screen. */
  async waitUntilGone() {
    await expect(byTestId(this.driver, LOCK_SCREEN)).not.toExist({ wait: UNLOCK_TIMEOUT_MS });
  }
}
