import { byTestId } from "../selectors";

// The avatar button in the navigation; rendered once each for the expanded and collapsed nav.
const MENU_TRIGGER = "account-menu-button";
const LOCK_NOW_ITEM = "account-menu-lock-now-button";
const LOG_OUT_ITEM = "account-menu-log-out-button";

/** Logs out through the account menu in the vault navigation. */
export async function logOut(driver: WebdriverIO.Browser) {
  await byTestId(driver, MENU_TRIGGER).click();
  await byTestId(driver, LOG_OUT_ITEM).click();
}

/** Locks through the account menu; only offered when the account has an unlock method. */
export async function lockNow(driver: WebdriverIO.Browser) {
  await byTestId(driver, MENU_TRIGGER).click();
  await byTestId(driver, LOCK_NOW_ITEM).click();
}
