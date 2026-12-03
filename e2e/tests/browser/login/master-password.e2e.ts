import { browser } from "@wdio/globals";

import { useExtension } from "../../../src/browser/fixtures";
import { EXTENSION_VAULT_URL } from "../../../src/browser/vault";
import { LoginPage } from "../../../src/login";

describe("extension master password login", () => {
  useExtension();

  it("logs into the vault with a master password", async () => {
    // Given the user is on the login page
    const login = new LoginPage(browser);

    // When the user logs in with a master password
    await login.logIn();

    // Then the user should be redirected to the vault page
    await login.waitForVault(EXTENSION_VAULT_URL);
  });
});
