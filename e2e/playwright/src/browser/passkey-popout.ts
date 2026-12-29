import { BrowserContext, JSHandle, Page } from "@playwright/test";

import type { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import type { UserId } from "@bitwarden/common/types/guid";
import type { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import type { VaultSettingsService } from "@bitwarden/common/vault/abstractions/vault-settings/vault-settings.service";

import { extensionManifest, popupUrl } from "./fixtures";

/**
 * The services of the extension's MainBackground (apps/browser/src/background/main.background.ts)
 * that the helpers here use. Not the class itself, which pulls the browser app into this type check.
 */
type MainBackground = {
  accountService: AccountService;
  cipherService: CipherService;
  vaultSettingsService: VaultSettingsService;
};

/** The background's global, where apps/browser/src/platform/background.ts assigns it. */
type BackgroundGlobal = { bitwardenMain?: MainBackground };

/** The global of an extension page, in an extension whose background is a page (MV2). */
type ExtensionPageGlobal = {
  chrome: { extension: { getBackgroundPage(): BackgroundGlobal | null } };
};

/**
 * Clicks `trigger` on a site and returns the passkey popout the extension opens for the
 * WebAuthn call it makes.
 */
export async function openPasskeyPopout(context: BrowserContext, trigger: () => Promise<void>) {
  const popout = context.waitForEvent("page");
  await trigger();

  const page = await popout;
  await page.waitForLoadState();
  return page;
}

/** Saves the new passkey as a new login item. */
export async function savePasskeyAsNewLogin(popout: Page) {
  await popout.getByRole("button", { name: "Save passkey as new login" }).click();
}

/** Picks the only passkey the popout offers. */
export async function pickOnlyPasskey(popout: Page) {
  await popout.locator("app-fido2-cipher-row").getByRole("button").click();
}

/** The extension's origin with a trailing slash, e.g. `moz-extension://<uuid>/`. */
async function extensionOrigin(context: BrowserContext): Promise<string> {
  // Not `URL.origin`, which is "null" for schemes that URL does not know.
  const { protocol, host } = new URL(await popupUrl(context));
  return `${protocol}//${host}/`;
}

/**
 * A handle to the extension's MainBackground. The manifest of the build decides where the
 * background runs: an MV3 build declares a service worker; an MV2 build declares a background
 * page, which any open extension page, e.g. the popup, can reach.
 */
async function bitwardenMain(context: BrowserContext): Promise<JSHandle<MainBackground>> {
  const origin = await extensionOrigin(context);
  const serviceWorker = extensionManifest().background?.service_worker;

  if (serviceWorker != null) {
    const worker = context.serviceWorkers().find((w) => w.url() === `${origin}${serviceWorker}`);
    if (worker === undefined) {
      throw new Error(`The extension's service worker ${serviceWorker} is not running.`);
    }

    return worker.evaluateHandle(() => {
      const main = (self as unknown as BackgroundGlobal).bitwardenMain;
      if (main == null) {
        throw new Error("The service worker has no bitwardenMain.");
      }
      return main;
    });
  }

  const page = context.pages().find((p) => p.url().startsWith(origin));
  if (page === undefined) {
    throw new Error("No extension page is open to reach the background page from.");
  }

  return page.evaluateHandle(() => {
    const background = (
      self as unknown as ExtensionPageGlobal
    ).chrome.extension.getBackgroundPage();
    if (background == null) {
      throw new Error("The extension has no background page.");
    }
    if (background.bitwardenMain == null) {
      throw new Error("The background page has no bitwardenMain.");
    }
    return background.bitwardenMain;
  });
}

/**
 * Makes the extension show passkey prompts in a popout window. By default it uses its toolbar
 * popup, which Playwright does not expose as a page.
 */
export async function showPasskeyPromptsInPopout(context: BrowserContext) {
  const main = await bitwardenMain(context);

  try {
    await main.evaluate((main) =>
      main.vaultSettingsService.setShowPasskeyPromptsInToolbarPopup(false),
    );
  } finally {
    await main.dispose();
  }
}

/**
 * Permanently deletes the active account's items holding a passkey for `rpId`, through the
 * extension's background, so runs against a shared account start from an empty site.
 */
export async function deletePasskeyItems(context: BrowserContext, rpId: string) {
  const main = await bitwardenMain(context);

  try {
    await main.evaluate(async (main, rpId) => {
      // Not firstValueFrom: this function runs in the extension, without this file's imports.
      const userId = await new Promise<UserId>((resolve, reject) => {
        const subscription = main.accountService.activeAccount$.subscribe((account) => {
          if (account == null) {
            reject(new Error("The extension has no active account."));
          } else {
            resolve(account.id);
          }
          queueMicrotask(() => subscription.unsubscribe());
        });
      });

      const ciphers = await main.cipherService.getAllDecrypted(userId);
      const ids = ciphers
        .filter((c) => c.login?.fido2Credentials?.some((f) => f.rpId === rpId))
        .map((c) => c.id);

      if (ids.length > 0) {
        await main.cipherService.deleteManyWithServer(ids, userId);
      }
    }, rpId);
  } finally {
    await main.dispose();
  }
}
