import { LoginPage } from "../../../src/login";
import { test } from "../../../src/web/fixtures";

const VAULT_URL = /#\/vault/;

test("logs into the vault with a master password", async ({ page }) => {
  // Given the user is on the login page
  await page.goto("/");
  const login = new LoginPage(page);

  // When the user logs in with a master password
  await login.logIn();

  // Then the user should be redirected to the vault page
  await login.waitForVault(VAULT_URL);
});
