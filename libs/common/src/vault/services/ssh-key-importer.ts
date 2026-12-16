import { import_ssh_key } from "@bitwarden/sdk-internal";

import { FeatureFlag } from "../../enums/feature-flag.enum";
import { ConfigService } from "../../platform/abstractions/config/config.service";
import { SshKeyView } from "../models/view/ssh-key.view";

/** Why an SSH key could not be imported. */
export const SshKeyImportFailure = Object.freeze({
  Parsing: "Parsing",
  UnsupportedKeyType: "UnsupportedKeyType",
  PasswordRequired: "PasswordRequired",
  WrongPassword: "WrongPassword",
  EcdsaDisabled: "EcdsaDisabled",
} as const);
export type SshKeyImportFailure = (typeof SshKeyImportFailure)[keyof typeof SshKeyImportFailure];

export class SshKeyImportError extends Error {
  constructor(readonly failure: SshKeyImportFailure) {
    super(failure);
  }
}

const ECDSA_KEY_TYPE_PREFIX = "ecdsa-sha2-";

/** Imports SSH private keys the way the vault stores them. */
export class SshKeyImporter {
  private ecdsaEnabled: boolean | undefined;

  constructor(private configService: ConfigService) {}

  /** Reads the feature flags {@link import} checks. */
  async loadFeatureFlags(): Promise<void> {
    this.ecdsaEnabled = (await this.configService.getFeatureFlag(FeatureFlag.SSHecdsa)) === true;
  }

  /**
   * Parses `privateKey` with the SDK's `import_ssh_key`. Returns the SDK's re-encoded private key,
   * public key and fingerprint. Throws {@link SshKeyImportError}, including for ECDSA keys while
   * the `SSHecdsa` flag is off. Requires {@link loadFeatureFlags}.
   */
  import(privateKey: string, password?: string): SshKeyView {
    if (this.ecdsaEnabled == null) {
      throw new Error("Call loadFeatureFlags before import");
    }

    const imported = this.parse(privateKey, password);

    if (imported.publicKey.startsWith(ECDSA_KEY_TYPE_PREFIX) && !this.ecdsaEnabled) {
      throw new SshKeyImportError(SshKeyImportFailure.EcdsaDisabled);
    }

    const view = new SshKeyView();
    view.privateKey = imported.privateKey;
    view.publicKey = imported.publicKey;
    view.keyFingerprint = imported.fingerprint;
    return view;
  }

  private parse(privateKey: string, password?: string) {
    try {
      return password == null ? import_ssh_key(privateKey) : import_ssh_key(privateKey, password);
    } catch (e) {
      // The SDK throws an `SshKeyImportError` carrying the failure as `variant`.
      const variant = (e as { variant?: string })?.variant;
      const failure = Object.values(SshKeyImportFailure).find((f) => f === variant);
      throw new SshKeyImportError(failure ?? SshKeyImportFailure.Parsing);
    }
  }
}
