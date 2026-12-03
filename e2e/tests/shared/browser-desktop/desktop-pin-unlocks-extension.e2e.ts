import { clickMenuItem, MenuItem } from "../../../src/desktop/app-menu";
import { watchReload } from "../../../src/desktop/lock";
import { DesktopSettings } from "../../../src/desktop/settings";
import { LockScreen } from "../../../src/lock-screen";
import { lockExtension, CROSS_CLIENT_TIMEOUT_MS } from "../../../src/shared/clients";
import { useExtensionNextToDesktop } from "../../../src/shared/desktop-fixtures";

const PIN = "1234";

describe("shared unlock between extension and desktop app", function () {
  this.timeout(CROSS_CLIENT_TIMEOUT_MS);

  const { extension, extensionBrowser: driver, desktop } = useExtensionNextToDesktop();

  it("unlocking desktop with a PIN unlocks the extension", async () => {
    // Given a desktop PIN
    const settings = new DesktopSettings(desktop);
    await settings.open();
    await settings.setPin(PIN);
    await settings.close();

    // When desktop locks, and with it the extension
    const desktopReloaded = await watchReload(desktop);
    await lockExtension(driver, extension, () => clickMenuItem(desktop, MenuItem.LockAll));
    const extensionLock = new LockScreen(driver);
    await extensionLock.waitUntilShown();

    // Then unlocking desktop with the PIN unlocks the extension
    await desktopReloaded();
    await new LockScreen(desktop).unlockWithPin(PIN);
    await extensionLock.waitUntilGone();
  });
});
