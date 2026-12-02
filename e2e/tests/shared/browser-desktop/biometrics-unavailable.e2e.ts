import { expect } from "@wdio/globals";

import { account } from "../../../src/credentials";
import { clickMenuItem, MenuItem } from "../../../src/desktop/app-menu";
import { LockScreen } from "../../../src/lock-screen";
import {
  desktopConnected,
  lockExtension,
  CROSS_CLIENT_TIMEOUT_MS,
} from "../../../src/shared/clients";
import { useExtensionNextToDesktop } from "../../../src/shared/desktop-fixtures";

// LockComponent refreshes its unlock options every second; one more covers the 500 ms status query.
const LOCK_SCREEN_POLL_MS = 2_000;

describe("shared unlock between extension and desktop app", function () {
  this.timeout(CROSS_CLIENT_TIMEOUT_MS);

  const { extension, extensionBrowser: driver, desktop } = useExtensionNextToDesktop();

  it("shows biometrics unavailable when desktop has them off", async () => {
    // When desktop locks, and with it the extension
    const connected = desktopConnected(driver);
    await lockExtension(driver, extension, () => clickMenuItem(desktop, MenuItem.LockAll));
    const extensionLock = new LockScreen(driver);
    await extensionLock.waitUntilShown();

    // Disconnected looks the same as unavailable; only a connected desktop's answer counts.
    await connected();
    await driver.pause(LOCK_SCREEN_POLL_MS);

    // Then biometrics are offered but disabled: desktop reports NotEnabledInConnectedDesktopApp.
    // A status the extension cannot explain hides the option instead.
    await expect(extensionLock.biometricSwapButton()).toBeDisplayed();
    await expect(extensionLock.biometricSwapButton()).toHaveAttribute("aria-disabled", "true");
    await expect(extensionLock.biometricUnlockButton()).not.toBeDisplayed();

    await extensionLock.unlockWithMasterPassword(account().password);
  });
});
