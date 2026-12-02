import { browser, expect } from "@wdio/globals";

import { BiometricRequestType, useBiometrics } from "../../src/desktop/biometrics";
import { dismissVaultOverlays, useDesktop } from "../../src/desktop/fixtures";
import { lockAll, LockOutcome } from "../../src/desktop/lock";
import { DesktopSettings } from "../../src/desktop/settings";
import { LockScreen } from "../../src/lock-screen";
import { LoginPage } from "../../src/login";
import { waitForUrl } from "../../src/poll";

const VAULT_URL = /#\/vault/;

describe("biometric unlock", () => {
  useDesktop();
  const biometrics = useBiometrics();

  it("enrolls in biometric unlock, locks and unlocks with biometrics", async () => {
    // Given a logged-in user
    const login = new LoginPage(browser);
    await login.logIn();
    await login.waitForVault(VAULT_URL);
    await dismissVaultOverlays(browser);

    // When the user turns on biometric unlock and locks
    const settings = new DesktopSettings(browser);
    await settings.open();
    await settings.enableBiometrics(biometrics);
    await settings.close();
    await lockAll(browser, LockOutcome.Reload);

    // Then the user unlocks with biometrics
    const lockScreen = new LockScreen(browser);
    await lockScreen.unlockWithBiometrics(() =>
      biometrics.approveNext(BiometricRequestType.Unlock),
    );
    await waitForUrl(browser, VAULT_URL);
    await expect(lockScreen.biometricUnlockButton()).not.toExist();
  });
});
