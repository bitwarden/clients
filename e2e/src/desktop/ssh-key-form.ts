import { readFileSync } from "node:fs";

import { ElectronApplication, expect, Locator, Page } from "@playwright/test";

import { runOrThrow } from "../process";

/** `ssh-keygen` arguments per key type, e.g. `-t ecdsa -b 256` for P-256. */
export const SshKeygenType = Object.freeze({
  Ed25519: ["-t", "ed25519"],
  EcdsaP256: ["-t", "ecdsa", "-b", "256"],
  EcdsaP384: ["-t", "ecdsa", "-b", "384"],
  Rsa: ["-t", "rsa", "-b", "3072"],
} as const);
export type SshKeygenType = (typeof SshKeygenType)[keyof typeof SshKeygenType];

export type GeneratedKey = {
  privateKey: string;
  /** e.g. `ssh-ed25519 AAAA... comment`. */
  publicKey: string;
};

const NEW_ITEM_BUTTON = "Add";
// libs/vault new item dialog.
const CHOOSE_ITEM_DIALOG = "Choose item to add";
const SSH_KEY_ITEM = "SSH key";
const IMPORT_BUTTON = "import-privateKey";
// libs/vault sshkey-section: the public key input.
const PUBLIC_KEY_INPUT = "#publicKey";
const OUTDATED_DIALOG_TITLE = "Outdated key type";

/** Generates an unencrypted key with `ssh-keygen` into `dir`. */
export async function generateKey(
  dir: string,
  name: string,
  type: SshKeygenType,
): Promise<GeneratedKey> {
  const path = `${dir}/${name}`;
  await runOrThrow("ssh-keygen", ["-q", ...type, "-N", "", "-C", name, "-f", path]);

  return {
    privateKey: readFileSync(path, "utf8"),
    publicKey: readFileSync(`${path}.pub`, "utf8").trim(),
  };
}

/** Drives the new SSH key item form (libs/vault sshkey-section). */
export class SshKeyForm {
  constructor(
    private app: ElectronApplication,
    private window: Page,
  ) {}

  /** Opens the add item form, which generates a key on open. */
  async open() {
    await this.window.getByRole("button", { name: NEW_ITEM_BUTTON, exact: true }).click();
    const chooseItem = this.window.getByRole("dialog").filter({ hasText: CHOOSE_ITEM_DIALOG });
    await chooseItem.getByText(SSH_KEY_ITEM, { exact: true }).click();
    await expect(this.publicKey()).not.toHaveValue("");
  }

  /** Puts `privateKey` on the clipboard and clicks the form's import button. */
  async importFromClipboard(privateKey: string) {
    await this.app.evaluate(({ clipboard }, text) => clipboard.writeText(text), privateKey);
    await this.window.getByTestId(IMPORT_BUTTON).click();
  }

  outdatedKeyWarning(): Locator {
    return this.window.getByRole("dialog").filter({ hasText: OUTDATED_DIALOG_TITLE });
  }

  publicKey(): Locator {
    return this.window.locator(PUBLIC_KEY_INPUT);
  }
}
