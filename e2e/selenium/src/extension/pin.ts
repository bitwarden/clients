import { byTestId, type PageDriver } from "../page.ts";

const ACCOUNT_SECURITY_ROUTE = "#/account-security";
const VAULT_ROUTE = "#/tabs/vault";

const PIN_CHECKBOX = byTestId("account-security-pin-checkbox");
const SET_PIN_DIALOG = byTestId("set-pin-dialog");
const SET_PIN_INPUT = byTestId("set-pin-input");
const SET_PIN_ON_RESTART_CHECKBOX = byTestId("set-pin-require-master-password-checkbox");
const SET_PIN_SUBMIT_BUTTON = byTestId("set-pin-submit-button");
const CURRENT_ACCOUNT_BUTTON = byTestId("current-account-button");
const LOCK_NOW_BUTTON = byTestId("account-switcher-lock-now-button");

export const LOCK_SCREEN_PIN_INPUT = byTestId("lock-pin-input");

/** Sets a PIN that survives an extension restart, and returns to the vault. */
export async function setPin(page: PageDriver, pin: string): Promise<void> {
  await page.navigate(ACCOUNT_SECURITY_ROUTE);
  await page.clickUntil(PIN_CHECKBOX, () => page.isVisible(SET_PIN_DIALOG));

  await page.type(SET_PIN_INPUT, pin);
  await page.clickUntil(
    SET_PIN_ON_RESTART_CHECKBOX,
    async () => !(await (await page.visible(SET_PIN_ON_RESTART_CHECKBOX)).isSelected()),
  );
  await page.clickUntil(SET_PIN_SUBMIT_BUTTON, async () => !(await page.isPresent(SET_PIN_DIALOG)));

  await page.navigate(VAULT_ROUTE);
}

/** Locks the active account from the account switcher. */
export async function lockNow(page: PageDriver): Promise<void> {
  await page.clickUntil(CURRENT_ACCOUNT_BUTTON, () => page.isVisible(LOCK_NOW_BUTTON));
  await page.click(LOCK_NOW_BUTTON);
}
