import { browser } from "@wdio/globals";

import { useDesktop } from "../../../src/desktop/fixtures";
import { LoginPage } from "../../../src/login";

const VAULT_URL = /#\/vault/;

describe("master password login", () => {
  useDesktop();

  it("logs into the vault with a master password", async () => {
    // Given the user is on the login page
    const login = new LoginPage(browser);

    // When the user logs in with a master password
    await login.logIn();

    // Then the user should be redirected to the vault page
    await login.waitForVault(VAULT_URL);
  });
});
