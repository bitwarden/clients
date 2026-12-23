import { BrowserContext, expect, Page } from "@playwright/test";

import { CURRENT_ACCOUNT_BUTTON } from "../browser/account-switcher";
import { popupUrl, reachLoginPage, reopenPopup, watchShutdown } from "../browser/fixtures";
import { enableFlags, FeatureFlag } from "../feature-flags";
import { LoginPage, logInToWebVault } from "../login";
import { newWebVaultPage } from "../web/fixtures";

// The popup redirects to a tab route (/tabs/vault or /tabs/current) once unlocked.
export const EXTENSION_VAULT_URL = /#\/tabs\//;
const EXTENSION_VAULT_ROUTE = "#/tabs/vault";
export const DESKTOP_VAULT_URL = /#\/vault/;
export const LOCK_URL = /#\/lock/;

/**
 * A lock or unlock reaches the other client on the next sync, at most 5 s apart, and web ↔
 * desktop relays through the extension (libs/common/src/key-management/shared-unlock).
 */
export const SYNC_TIMEOUT_MS = 30_000;

// Logged by the extension's DesktopIpcTransport once the handshake with desktop completed.
const DESKTOP_CONNECTED_LOG = "[IPC] Connected to Bitwarden Desktop App with version";
const DESKTOP_CONNECT_TIMEOUT_MS = 30_000;
const EXTENSION_SCHEME = "chrome-extension://";

/** Values of `BiometricsStatus` (libs/key-management/src/biometrics/biometrics-status.ts). */
export const BiometricsStatus = Object.freeze({
  NotEnabledInConnectedDesktopApp: 8,
} as const);
export type BiometricsStatus = (typeof BiometricsStatus)[keyof typeof BiometricsStatus];

/** The extension popup, and its URL to reopen it after the extension restarts. */
export type Extension = { popup: Page; url: string };

/**
 * Turns `flags` on in the extension, then logs in. The extension reloads first: it reads the IPC
 * content script flag once on start. Reloading closes `popup`.
 */
export async function logInToExtension(
  context: BrowserContext,
  popup: Page,
  flags: FeatureFlag[],
): Promise<Extension> {
  const url = await popupUrl(context);
  await enableFlags(popup, flags);

  const shutdown = await watchShutdown(context);
  // `chrome` only exists in extension pages, which the test types do not describe. The reload
  // may close the page before `evaluate` returns.
  await popup
    .evaluate(() => (globalThis as any).chrome.runtime.reload())
    .catch((): void => undefined);
  await shutdown();

  const reopened = await reopenPopup(context, url);
  await reachLoginPage(reopened);

  const login = new LoginPage(reopened);
  await login.logIn();
  await login.waitForVault(EXTENSION_VAULT_URL);

  return { popup: reopened, url };
}

/** Logs in to the web vault in a new tab. Open it after the extension started, for its content script. */
export async function logInToWeb(context: BrowserContext, flags: FeatureFlag[]): Promise<Page> {
  const tab = await newWebVaultPage(context);
  await logInToWebVault(tab);
  await enableFlags(tab, flags);

  return tab;
}

/** Turns `flags` on in the desktop app, then logs in. */
export async function logInToDesktop(window: Page, flags: FeatureFlag[]): Promise<void> {
  await enableFlags(window, flags);

  const login = new LoginPage(window);
  await login.logIn();
  await login.waitForVault(DESKTOP_VAULT_URL);
}

/**
 * Back to the vault tab, e.g. from settings, where the account switcher is. Named explicitly:
 * the popup reopens on the last route it showed.
 */
export async function openExtensionVault(extension: Extension) {
  await extension.popup.goto(`${extension.url}${EXTENSION_VAULT_ROUTE}`);
  await extension.popup.waitForURL(EXTENSION_VAULT_URL);
  // Route transitions briefly render two pages.
  await expect(extension.popup.getByTestId(CURRENT_ACCOUNT_BUTTON).first()).toBeVisible();
}

/**
 * Waits for the next extension instance to reach desktop. Call before it starts, e.g. before
 * locking. Until then the extension reports desktop biometrics as DesktopDisconnected.
 */
export function desktopConnected(context: BrowserContext): () => Promise<void> {
  let connected = false;
  context.on("serviceworker", (worker) =>
    worker.on("console", (message) => {
      connected ||= message.text().includes(DESKTOP_CONNECTED_LOG);
    }),
  );

  return () =>
    expect
      .poll(() => connected, {
        timeout: DESKTOP_CONNECT_TIMEOUT_MS,
        message: "The extension never connected to desktop",
      })
      .toBe(true);
}

/**
 * Waits until desktop answers the extension's biometrics status query for the active account
 * with `status`. The extension lock screen shows the same query's answer.
 */
export async function desktopBiometrics(context: BrowserContext, status: BiometricsStatus) {
  await expect
    .poll(() => biometricsStatus(context), {
      timeout: DESKTOP_CONNECT_TIMEOUT_MS,
      message: "Desktop never answered the extension's biometrics status query",
    })
    .toBe(status);
}

/**
 * The status `BackgroundBrowserBiometricsService.getBiometricsStatusForUser` returns for the
 * active account, or `undefined` while the extension's service worker is starting.
 */
async function biometricsStatus(context: BrowserContext): Promise<number | undefined> {
  const worker = context.serviceWorkers().find((w) => w.url().startsWith(EXTENSION_SCHEME));
  if (worker === undefined) {
    return undefined;
  }

  return worker
    .evaluate(async (): Promise<number | undefined> => {
      const main = (globalThis as any).bitwardenMain;
      if (main?.initializationCompleted !== true) {
        return undefined;
      }

      // Not firstValueFrom: this function runs in the extension, without this file's imports.
      const userId = await new Promise<string | undefined>((resolve) => {
        const subscription = main.accountService.activeAccount$.subscribe(
          (account: { id: string } | null) => {
            resolve(account?.id);
            queueMicrotask(() => subscription.unsubscribe());
          },
        );
      });
      if (userId === undefined) {
        return undefined;
      }

      return await main.biometricsService.getBiometricsStatusForUser(userId);
    })
    .catch((): undefined => undefined);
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
export async function checkExtensionTimeout(context: BrowserContext) {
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
