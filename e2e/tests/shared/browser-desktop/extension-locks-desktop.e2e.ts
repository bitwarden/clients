import { lockNow as lockExtensionNow } from "../../../src/browser/account-switcher";
import { account } from "../../../src/credentials";
import { watchReload } from "../../../src/desktop/lock";
import { LockScreen } from "../../../src/lock-screen";
import { waitForUrl } from "../../../src/poll";
import {
  LOCK_URL,
  lockExtension,
  SYNC_TIMEOUT_MS,
  CROSS_CLIENT_TIMEOUT_MS,
} from "../../../src/shared/clients";
import { useExtensionNextToDesktop } from "../../../src/shared/desktop-fixtures";

describe("shared unlock between extension and desktop app", function () {
  this.timeout(CROSS_CLIENT_TIMEOUT_MS);

  const { extension, extensionBrowser: driver, desktop } = useExtensionNextToDesktop();

  it("locking the extension locks desktop, unlocking the extension unlocks desktop", async () => {
    // When the extension locks
    const desktopReloaded = await watchReload(desktop);
    await lockExtension(driver, extension, () => lockExtensionNow(driver));

    // Then desktop locks
    await desktopReloaded();
    await waitForUrl(desktop, LOCK_URL, { timeout: SYNC_TIMEOUT_MS });
    const desktopLock = new LockScreen(desktop);
    await desktopLock.waitUntilShown();

    // And unlocking the extension unlocks desktop
    await new LockScreen(driver).unlockWithMasterPassword(account().password);
    await desktopLock.waitUntilGone();
  });
});
