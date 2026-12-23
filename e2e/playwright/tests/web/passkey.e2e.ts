import { account } from "../../src/credentials";
import { LoginPage } from "../../src/login";
import { skipUnlessBrowser } from "../../src/supported-browsers";
import { logOut } from "../../src/web/account-menu";
import { expect, test } from "../../src/web/fixtures";
import { PasskeySettingsPage } from "../../src/web/passkey-settings";
import { VirtualAuthenticator } from "../../src/web/virtual-authenticator";

const VAULT_URL = /#\/vault/;
const LOGIN_URL = /#\/login/;
const POST_LOGIN_TIMEOUT_MS = 60_000;

const PASSKEY_NAME = "e2e-prf";

skipUnlessBrowser("chromium", "The virtual authenticator needs the Chrome DevTools Protocol.");

test("logs in with a PRF passkey added in settings", async ({ page }) => {
  const user = account();
  const authenticator = await VirtualAuthenticator.attach(page);
  const login = new LoginPage(page);
  const settings = new PasskeySettingsPage(page);

  // Log in with the master password and register the passkey.
  await page.goto("/");
  await login.logIn();
  await page.waitForURL(VAULT_URL, { timeout: POST_LOGIN_TIMEOUT_MS });

  await settings.open();
  await settings.removeAll(PASSKEY_NAME, user.password);
  await settings.addWithPrf(PASSKEY_NAME, user.password);

  await logOut(page);
  await page.waitForURL(LOGIN_URL);

  // The PRF output decrypts the user key, so the vault opens without a master password.
  await login.logInWithPasskey();
  await page.waitForURL(VAULT_URL, { timeout: POST_LOGIN_TIMEOUT_MS });
  await expect(page.getByTestId("login-master-password-input")).toBeHidden();

  // The virtual authenticator dies with the test; drop its server-side twin.
  await settings.open();
  await settings.removeAll(PASSKEY_NAME, user.password);
  await authenticator.detach();
});
