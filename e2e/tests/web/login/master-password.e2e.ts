import { browser } from "@wdio/globals";

import { LoginPage } from "../../../src/login";
import { waitForUrl } from "../../../src/poll";
import { useFreshSession } from "../../../src/web/fixtures";
import { SETUP_EXTENSION_URL, skipExtensionSetup } from "../../../src/web/onboarding";

const VAULT_URL = /#\/vault/;
const POST_LOGIN_URL = new RegExp(`${VAULT_URL.source}|${SETUP_EXTENSION_URL.source}`);
const POST_LOGIN_TIMEOUT_MS = 60_000;

describe("master password login", () => {
  useFreshSession();

  it("logs into the vault with a master password", async () => {
    // Given the user is on the login page
    await browser.url("/");
    const login = new LoginPage(browser);

    // When the user logs in with a master password
    await login.logIn();

    // Then the user should be redirected to the vault page, past the extension setup prompt
    await waitForUrl(browser, POST_LOGIN_URL, { timeout: POST_LOGIN_TIMEOUT_MS });
    await skipExtensionSetup(browser);
    await login.waitForVault(VAULT_URL);
  });
});
