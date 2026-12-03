import { AccountSecurityPage } from "../../../src/browser/account-security";
import { clickMenuItem, MenuItem } from "../../../src/desktop/app-menu";
import { watchReload } from "../../../src/desktop/lock";
import { LockScreen } from "../../../src/lock-screen";
import { lockExtension, CROSS_CLIENT_TIMEOUT_MS } from "../../../src/shared/clients";
import { useExtensionNextToDesktop } from "../../../src/shared/desktop-fixtures";

const PIN = "1234";

describe("shared unlock between extension and desktop app", function () {
  this.timeout(CROSS_CLIENT_TIMEOUT_MS);

  const { extension, extensionBrowser: driver, desktop } = useExtensionNextToDesktop();

  it("unlocking the extension with a PIN unlocks desktop", async () => {
    // Given an extension PIN
    const settings = new AccountSecurityPage(driver);
    await settings.open(extension.popupUrl);
    await settings.setPin(PIN);

    // When desktop locks, and with it the extension
    const desktopReloaded = await watchReload(desktop);
    await lockExtension(driver, extension, () => clickMenuItem(desktop, MenuItem.LockAll));
    await desktopReloaded();
    const desktopLock = new LockScreen(desktop);
    await desktopLock.waitUntilShown();

    // Then unlocking the extension with the PIN unlocks desktop
    await new LockScreen(driver).unlockWithPin(PIN);
    await desktopLock.waitUntilGone();
  });
});
