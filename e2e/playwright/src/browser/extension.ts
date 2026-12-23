import { BrowserContext, expect, Page } from "@playwright/test";

import { LOCK_URL } from "../lock-screen";

import { CURRENT_ACCOUNT_BUTTON } from "./account-switcher";
import { reopenPopup, watchShutdown } from "./fixtures";

const EXTENSION_SCHEME = "chrome-extension://";
// The popup redirects to a tab route (/tabs/vault or /tabs/current) once unlocked.
export const EXTENSION_VAULT_URL = /#\/tabs\//;
const EXTENSION_VAULT_ROUTE = "#/tabs/vault";

/** The extension popup, and its URL to reopen it after the extension restarts. */
export type Extension = { popup: Page; url: string };

/**
 * Back to the vault tab, e.g. from settings, where the account switcher is. Named explicitly:
 * the popup reopens on the last route it showed.
 */
export async function openExtensionVault(extension: Extension): Promise<void> {
  await extension.popup.goto(`${extension.url}${EXTENSION_VAULT_ROUTE}`);
  await extension.popup.waitForURL(EXTENSION_VAULT_URL);
  // Route transitions briefly render two pages.
  await expect(extension.popup.getByTestId(CURRENT_ACCOUNT_BUTTON).first()).toBeVisible();
}

/**
 * Runs `lock`, which locks the extension directly or through shared unlock, and waits for the
 * extension to restart, which closes its pages. Reopens the popup on the lock screen.
 */
export async function lockExtension(
  context: BrowserContext,
  extension: Extension,
  lock: () => Promise<void>,
): Promise<Extension> {
  const shutdown = await watchShutdown(context);
  await lock();
  await shutdown();

  const popup = await reopenPopup(context, extension.url);
  await popup.waitForURL(LOCK_URL);

  return { popup, url: extension.url };
}

/**
 * Runs `VaultTimeoutService.checkVaultTimeout` in the extension's service worker. Wakes the worker,
 * which MV3 may suspend between the service's interval checks.
 */
export async function checkExtensionTimeout(context: BrowserContext): Promise<void> {
  const worker = context.serviceWorkers().find((w) => w.url().startsWith(EXTENSION_SCHEME));
  if (worker === undefined) {
    throw new Error("The extension's service worker is not running.");
  }

  await worker.evaluate(async () => {
    const main = (globalThis as any).bitwardenMain;
    if (main?.initializationCompleted !== true) {
      throw new Error("The extension's background has not finished initializing.");
    }

    await main.vaultTimeoutService.checkVaultTimeout();
  });
}
