import { BrowserContext, Page } from "@playwright/test";

const EXTENSION_SCHEME = "chrome-extension://";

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

/**
 * Permanently deletes the active account's items holding a passkey for `rpId`, through the
 * extension's background, so runs against a shared account start from an empty site.
 */
export async function deletePasskeyItems(context: BrowserContext, rpId: string) {
  const worker = context.serviceWorkers().find((w) => w.url().startsWith(EXTENSION_SCHEME));
  if (worker === undefined) {
    throw new Error("The extension's service worker is not running.");
  }

  await worker.evaluate(async (rpId) => {
    // Assigned in apps/browser/src/platform/background.ts.
    const main = (self as any).bitwardenMain;
    const userId = await new Promise<string>((resolve) => {
      const subscription = main.accountService.activeAccount$.subscribe(
        (account: { id: string }) => {
          resolve(account.id);
          queueMicrotask(() => subscription.unsubscribe());
        },
      );
    });

    const ciphers: any[] = await main.cipherService.getAllDecrypted(userId);
    const ids = ciphers
      .filter((c) => c.login?.fido2Credentials?.some((f: any) => f.rpId === rpId))
      .map((c) => c.id);

    if (ids.length > 0) {
      await main.cipherService.deleteManyWithServer(ids, userId);
    }
  }, rpId);
}
