import { xpathLiteral } from "../selectors";

// The trigger is the active account's avatar, labelled with a name the test does not know.
const SWITCHER_TRIGGER = "app-account-switcher-v2 button:has(bit-avatar)";

function menuItem(text: string): string {
  return `//*[@role="menuitem"][contains(., ${xpathLiteral(text)})]`;
}

/** Opens the account switcher menu in the header and signs in another account from it. */
export async function addAccount(driver: WebdriverIO.Browser) {
  await driver.$(SWITCHER_TRIGGER).click();
  await driver.$(menuItem("Add account")).click();
}

/** Switches to the inactive account `email` from the header's account switcher. */
export async function switchAccount(driver: WebdriverIO.Browser, email: string) {
  await driver.$(SWITCHER_TRIGGER).click();
  await driver.$(menuItem(email)).click();
}
