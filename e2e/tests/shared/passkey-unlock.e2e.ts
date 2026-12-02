import { lockNow, waitForPopupToClose } from "../../src/browser/account-switcher";
import { useExtension } from "../../src/browser/fixtures";
import { EXTENSION_VAULT_URL } from "../../src/browser/vault";
import { account } from "../../src/credentials";
import { LockScreen } from "../../src/lock-screen";
import { LoginPage, logInToWebVault } from "../../src/login";
import { waitForUrl } from "../../src/poll";
import { extensionBrowser, LOCK_URL, CROSS_CLIENT_TIMEOUT_MS } from "../../src/shared/clients";
import { PasskeySettingsPage } from "../../src/web/passkey-settings";
import { VirtualAuthenticator } from "../../src/web/virtual-authenticator";

/**
 * A passkey registered on the web vault unlocks the browser extension.
 *
 *   tab 1: web vault ──► register PRF passkey ─────────────────────► popup ──► unlock with passkey
 *   tab 2:                                     popup ──► log in ──► lock
 *
 * Virtual authenticators belong to a tab and their PRF secrets cannot be exported, so the
 * passkey is registered and used in one tab. Lock closes every extension view, so login and
 * lock happen in a second tab, and the first reopens the popup afterwards. The extension
 * asserts for the rpId of its environment's web vault ("localhost"), the one registered for.
 */

const POST_LOGIN_TIMEOUT_MS = 60_000;

const PASSKEY_NAME = "e2e-shared-prf";

describe("passkey unlock of the extension", function () {
  this.timeout(CROSS_CLIENT_TIMEOUT_MS);

  const driver = extensionBrowser();
  const extension = useExtension({ driver });

  it("unlocks the extension with a passkey registered on the web vault", async () => {
    const user = account();

    // Given a PRF passkey registered on the web vault, in a tab with its authenticator
    await driver.newWindow("about:blank");
    const web = await driver.getWindowHandle();
    const authenticator = await VirtualAuthenticator.attach(driver);
    await logInToWebVault(driver);
    const webSettings = new PasskeySettingsPage(driver);
    await webSettings.open();
    await webSettings.removeAll(PASSKEY_NAME, user.password);
    await webSettings.addWithPrf(PASSKEY_NAME, user.password);

    // And a logged in extension, locked
    await driver.switchToWindow(extension.popupWindow);
    const extensionLogin = new LoginPage(driver);
    await extensionLogin.logIn();
    await extensionLogin.waitForVault(EXTENSION_VAULT_URL);
    const popup = extension.popupWindow;
    await lockNow(driver);
    await waitForPopupToClose(driver, popup);

    // When the popup reopens in the authenticator's tab and the user unlocks with the passkey
    await extension.reopenPopup(web);
    await waitForUrl(driver, LOCK_URL);
    const lockScreen = new LockScreen(driver);
    await lockScreen.waitUntilShown();
    await lockScreen.unlockWithPasskey().click();

    // Then the extension unlocks
    await waitForUrl(driver, EXTENSION_VAULT_URL, { timeout: POST_LOGIN_TIMEOUT_MS });
    await lockScreen.waitUntilGone();

    // The virtual authenticator dies with the test; drop its server-side twin.
    await authenticator.detach();
    await driver.newWindow("about:blank");
    await logInToWebVault(driver);
    const cleanupSettings = new PasskeySettingsPage(driver);
    await cleanupSettings.open();
    await cleanupSettings.removeAll(PASSKEY_NAME, user.password);
  });
});
