import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "../../src/desktop/fixtures";
import {
  GeneratedKey,
  generateKey,
  SshKeyForm,
  SshKeygenType,
} from "../../src/desktop/ssh-key-form";
import { disableFlags, FeatureFlag } from "../../src/feature-flags";
import { LoginPage } from "../../src/login";

/**
 * Importing an SSH key from the clipboard warns about outdated key types (libs/vault
 * DefaultSshImportPromptService).
 */

const VAULT_URL = /#\/vault/;
const WARNING_TEXT =
  "This key type uses outdated cryptography. Are you sure you want to import it?";

const OUTDATED_KEYS = [
  { name: "Ed25519", type: SshKeygenType.Ed25519 },
  { name: "ECDSA P-256", type: SshKeygenType.EcdsaP256 },
];
const CURRENT_KEYS = [
  { name: "RSA", type: SshKeygenType.Rsa },
  { name: "ECDSA P-384", type: SshKeygenType.EcdsaP384 },
];

let dir: string;
let form: SshKeyForm;

test.beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "bw-ssh-import-e2e-"));
});

test.afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

test.beforeEach(async ({ app, window }) => {
  // The redesigned vault replaces the "Add" menu.
  await disableFlags(window, [FeatureFlag.VFO1Foundation]);

  const login = new LoginPage(window);
  await login.logIn();
  await login.waitForVault(VAULT_URL);

  form = new SshKeyForm(app, window);
  await form.open();
});

async function keyOf(name: string, type: SshKeygenType): Promise<GeneratedKey> {
  return generateKey(dir, name.replace(/\W/g, "-"), type);
}

for (const { name, type } of OUTDATED_KEYS) {
  test(`warns before importing an ${name} key`, async () => {
    const key = await keyOf(name, type);

    // When the user imports the key
    await form.importFromClipboard(key.privateKey);

    // Then a warning asks to confirm, and confirming imports the key
    const warning = form.outdatedKeyWarning();
    await expect(warning).toContainText(WARNING_TEXT);
    await warning.getByRole("button", { name: "Yes" }).click();

    await expect(warning).toBeHidden();
    await expect(form.publicKey()).toHaveValue(key.publicKey);
  });
}

test("keeps the generated key when the warning is declined", async () => {
  const key = await keyOf("declined", SshKeygenType.Ed25519);
  const generated = await form.publicKey().inputValue();

  // When the user imports an outdated key, and declines the warning
  await form.importFromClipboard(key.privateKey);
  const warning = form.outdatedKeyWarning();
  await warning.getByRole("button", { name: "No" }).click();

  // Then the form keeps the generated key
  await expect(warning).toBeHidden();
  await expect(form.publicKey()).toHaveValue(generated);
});

for (const { name, type } of CURRENT_KEYS) {
  test(`imports an ${name} key without a warning`, async () => {
    const key = await keyOf(name, type);

    // When the user imports the key
    await form.importFromClipboard(key.privateKey);

    // Then it is imported right away
    await expect(form.publicKey()).toHaveValue(key.publicKey);
    await expect(form.outdatedKeyWarning()).toHaveCount(0);
  });
}
