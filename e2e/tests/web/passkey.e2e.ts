import { browser, expect } from "@wdio/globals";

import { skipUnlessChrome } from "../../src/capabilities";
import { account } from "../../src/credentials";
import { LoginPage } from "../../src/login";
import { waitForUrl } from "../../src/poll";
import { logOut } from "../../src/web/account-menu";
import { useFreshSession } from "../../src/web/fixtures";
import {
  SETUP_EXTENSION_URL,
  skipExtensionSetup,
  skipOnboardingDialogs,
} from "../../src/web/onboarding";
import { PasskeySettingsPage } from "../../src/web/passkey-settings";
import { VirtualAuthenticator } from "../../src/web/virtual-authenticator";

const VAULT_URL = /#\/vault/;
const LOGIN_URL = /#\/login/;
const POST_LOGIN_URL = new RegExp(`${VAULT_URL.source}|${SETUP_EXTENSION_URL.source}`);
const POST_LOGIN_TIMEOUT_MS = 60_000;

const PASSKEY_NAME = "e2e-prf";

describe("passkey login", () => {
  before(function () {
    skipUnlessChrome(this);
  });

  useFreshSession();

  it("logs in with a PRF passkey added in settings", async () => {
    const user = account();
    const authenticator = await VirtualAuthenticator.attach(browser);
    const login = new LoginPage(browser);
    const settings = new PasskeySettingsPage(browser);

    // Log in with the master password and register the passkey.
    await browser.url("/");
    await login.logIn();
    await waitForUrl(browser, POST_LOGIN_URL, { timeout: POST_LOGIN_TIMEOUT_MS });
    await skipExtensionSetup(browser);
    await skipOnboardingDialogs(browser);

    await settings.open();
    await settings.removeAll(PASSKEY_NAME, user.password);
    await settings.addWithPrf(PASSKEY_NAME, user.password);

    await logOut(browser);
    await waitForUrl(browser, LOGIN_URL);

    // The PRF output decrypts the user key, so the vault opens without a master password.
    await login.logInWithPasskey();
    await waitForUrl(browser, POST_LOGIN_URL, { timeout: POST_LOGIN_TIMEOUT_MS });
    await skipExtensionSetup(browser);
    await skipOnboardingDialogs(browser);
    await login.waitForVault(VAULT_URL);
    await expect(login.masterPasswordInput).not.toBeDisplayed();

    // The virtual authenticator dies with the test; drop its server-side twin.
    await settings.open();
    await settings.removeAll(PASSKEY_NAME, user.password);
    await authenticator.detach();
  });
});
