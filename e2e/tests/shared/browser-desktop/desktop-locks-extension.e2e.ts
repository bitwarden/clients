import { account } from "../../../src/credentials";
import { clickMenuItem, MenuItem } from "../../../src/desktop/app-menu";
import { watchReload } from "../../../src/desktop/lock";
import { LockScreen } from "../../../src/lock-screen";
import { waitForUrl } from "../../../src/poll";
import { LOCK_URL, lockExtension, CROSS_CLIENT_TIMEOUT_MS } from "../../../src/shared/clients";
import { useExtensionNextToDesktop } from "../../../src/shared/desktop-fixtures";

describe("shared unlock between extension and desktop app", function () {
  this.timeout(CROSS_CLIENT_TIMEOUT_MS);

  const { extension, extensionBrowser: driver, desktop } = useExtensionNextToDesktop();

  it("locking desktop locks the extension, unlocking desktop unlocks the extension", async () => {
    // When desktop locks
    const desktopReloaded = await watchReload(desktop);
    await lockExtension(driver, extension, () => clickMenuItem(desktop, MenuItem.LockAll));

    // Then the extension locks
    const extensionLock = new LockScreen(driver);
    await extensionLock.waitUntilShown();
    await desktopReloaded();
    await waitForUrl(desktop, LOCK_URL);

    // And unlocking desktop unlocks the extension
    await new LockScreen(desktop).unlockWithMasterPassword(account().password);
    await extensionLock.waitUntilGone();
  });
});
