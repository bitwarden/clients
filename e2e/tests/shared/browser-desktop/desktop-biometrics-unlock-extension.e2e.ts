import { clickMenuItem, MenuItem } from "../../../src/desktop/app-menu";
import { BiometricRequestType } from "../../../src/desktop/biometrics";
import { watchReload } from "../../../src/desktop/lock";
import { DesktopSettings } from "../../../src/desktop/settings";
import { LockScreen } from "../../../src/lock-screen";
import { lockExtension, CROSS_CLIENT_TIMEOUT_MS } from "../../../src/shared/clients";
import { useExtensionNextToDesktop } from "../../../src/shared/desktop-fixtures";

describe("shared unlock between extension and desktop app", function () {
  this.timeout(CROSS_CLIENT_TIMEOUT_MS);

  const { extension, extensionBrowser: driver, desktop, biometrics } = useExtensionNextToDesktop();

  it("unlocks the extension with desktop biometrics", async () => {
    // Given desktop biometrics
    const settings = new DesktopSettings(desktop);
    await settings.open();
    await settings.enableBiometrics(biometrics);
    await settings.close();

    // When desktop locks, and with it the extension
    const desktopReloaded = await watchReload(desktop);
    await lockExtension(driver, extension, () => clickMenuItem(desktop, MenuItem.LockAll));
    await desktopReloaded();
    const desktopLock = new LockScreen(desktop);
    await desktopLock.waitUntilShown();

    // Then the extension unlocks once desktop approves the biometric request
    await new LockScreen(driver).unlockWithBiometrics(() =>
      biometrics.approveNext(BiometricRequestType.Unlock),
    );
    await desktopLock.waitUntilGone();
  });
});
