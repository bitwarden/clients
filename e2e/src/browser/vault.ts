import { expect } from "@wdio/globals";

import { waitForUrl } from "../poll";
import { byTestId } from "../selectors";

import { CURRENT_ACCOUNT_BUTTON } from "./account-switcher";
import { ExtensionHandle } from "./fixtures";

// The popup redirects to a tab route (/tabs/vault or /tabs/current) once unlocked.
export const EXTENSION_VAULT_URL = /#\/tabs\//;
export const EXTENSION_VAULT_ROUTE = "#/tabs/vault";

/**
 * Back to the vault tab, e.g. from settings, where the account switcher is. Named explicitly:
 * the popup reopens on the last route it showed.
 */
export async function openExtensionVault(driver: WebdriverIO.Browser, extension: ExtensionHandle) {
  await driver.url(`${extension.popupUrl}${EXTENSION_VAULT_ROUTE}`);
  await waitForUrl(driver, EXTENSION_VAULT_URL);
  await expect(byTestId(driver, CURRENT_ACCOUNT_BUTTON)).toBeDisplayed();
}
