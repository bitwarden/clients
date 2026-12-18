import { Injectable } from "@angular/core";
import { firstValueFrom } from "rxjs";

import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { SshKeyApi } from "@bitwarden/common/vault/models/api/ssh-key.api";
import { SshKeyData } from "@bitwarden/common/vault/models/data/ssh-key.data";
import { DialogService, ToastService } from "@bitwarden/components";
import { SshKeyPasswordPromptComponent } from "@bitwarden/importer-ui";
import { import_ssh_key, SshKeyImportError, SshKeyView } from "@bitwarden/sdk-internal";

import { SshImportFailureHandler, SshImportPromptService } from "./ssh-import-prompt.service";

/**
 * Used to import ssh keys and prompt for their password.
 */
@Injectable()
export class DefaultSshImportPromptService implements SshImportPromptService {
  private static readonly ECDSA_KEY_TYPES = [
    "ecdsa-sha2-nistp256",
    "ecdsa-sha2-nistp384",
    "ecdsa-sha2-nistp521",
  ];

  private static readonly LEGACY_PEM_HEADER = /^-----BEGIN (?:ENCRYPTED |RSA )?PRIVATE KEY-----/;

  private static readonly POST_QUANTUM_KEY_TYPES = ["ssh-mldsa44-ed25519", "ssh-mldsa87-p384"];

  constructor(
    private dialogService: DialogService,
    private toastService: ToastService,
    private platformUtilsService: PlatformUtilsService,
    private i18nService: I18nService,
    private configService: ConfigService,
    private logService: LogService,
  ) {}

  async importSshKeyFromClipboard(): Promise<SshKeyData | null> {
    const key = await this.platformUtilsService.readFromClipboard();

    let isPasswordProtectedSshKey = false;

    let parsedKey: SshKeyView | null = null;

    try {
      parsedKey = import_ssh_key(key);
    } catch (e) {
      const error = e as SshKeyImportError;
      if (error.variant === "PasswordRequired" || error.variant === "WrongPassword") {
        isPasswordProtectedSshKey = true;
      } else {
        this.reportImportFailure(undefined, error.variant);
        return null;
      }
    }

    if (isPasswordProtectedSshKey) {
      for (;;) {
        const password = await this.getSshKeyPassword();
        if (password === "" || password == null) {
          return null;
        }

        try {
          parsedKey = import_ssh_key(key, password);
          break;
        } catch (e) {
          const error = e as SshKeyImportError;
          if (error.variant !== "WrongPassword") {
            this.reportImportFailure(undefined, error.variant);
            return null;
          }
        }
      }
    }

    const isEcdsaKey = DefaultSshImportPromptService.ECDSA_KEY_TYPES.some((type) =>
      parsedKey!.publicKey.startsWith(type),
    );
    if (isEcdsaKey) {
      const ecdsaEnabled = await this.configService.getFeatureFlag(FeatureFlag.SSHecdsa);
      if (!ecdsaEnabled) {
        this.reportImportFailure(
          undefined,
          "UnsupportedKeyType",
          "ECDSA key type is disabled by the SSHecdsa feature flag",
        );

        return null;
      }
    }

    const isPostQuantumKey = DefaultSshImportPromptService.POST_QUANTUM_KEY_TYPES.some((type) =>
      parsedKey!.publicKey.startsWith(type),
    );
    if (isPostQuantumKey) {
      const postQuantumEnabled = await this.configService.getFeatureFlag(
        FeatureFlag.PostQuantumSshKeys,
      );
      if (!postQuantumEnabled) {
        this.reportImportFailure(
          undefined,
          "UnsupportedKeyType",
          "Post-quantum key type is disabled by the PostQuantumSshKeys feature flag",
        );

        return null;
      }
    }

    this.toastService.showToast({
      variant: "success",
      title: "",
      message: this.i18nService.t("sshKeyImported"),
    });

    return new SshKeyData(
      new SshKeyApi({
        privateKey: parsedKey!.privateKey,
        publicKey: parsedKey!.publicKey,
        keyFingerprint: parsedKey!.fingerprint,
      }),
    );
  }

  async importSshKey(key: string, onFailure?: SshImportFailureHandler): Promise<SshKeyData | null> {
    if (key == null || key.trim() === "") {
      this.reportImportFailure(onFailure, "Parsing", "input is empty", "sshKeyEmptyFile");
      return null;
    }

    let isPasswordProtectedSshKey = false;

    let parsedKey: SshKeyView | null = null;

    try {
      parsedKey = import_ssh_key(key);
    } catch (e) {
      const error = e as SshKeyImportError;
      if (error.variant === "PasswordRequired" || error.variant === "WrongPassword") {
        isPasswordProtectedSshKey = true;
      } else {
        this.reportImportFailure(onFailure, error.variant);
        return null;
      }
    }

    if (isPasswordProtectedSshKey) {
      const password = await this.getSshKeyPassword();
      if (password === "" || password == null) {
        return null;
      }

      try {
        parsedKey = import_ssh_key(key, password);
      } catch (e) {
        const error = e as SshKeyImportError;
        this.reportImportFailure(onFailure, error.variant);
        return null;
      }
    }

    const isEcdsaKey = DefaultSshImportPromptService.ECDSA_KEY_TYPES.some((type) =>
      parsedKey!.publicKey.startsWith(type),
    );
    if (isEcdsaKey) {
      const ecdsaEnabled = await this.configService.getFeatureFlag(FeatureFlag.SSHecdsa);
      if (!ecdsaEnabled) {
        this.reportImportFailure(
          onFailure,
          "UnsupportedKeyType",
          "ECDSA key type is disabled by the SSHecdsa feature flag",
          "sshKeyTypeNotAvailable",
        );

        return null;
      }
    }

    const isPostQuantumKey = DefaultSshImportPromptService.POST_QUANTUM_KEY_TYPES.some((type) =>
      parsedKey!.publicKey.startsWith(type),
    );
    if (isPostQuantumKey) {
      const postQuantumEnabled = await this.configService.getFeatureFlag(
        FeatureFlag.PostQuantumSshKeys,
      );
      if (!postQuantumEnabled) {
        this.reportImportFailure(
          onFailure,
          "UnsupportedKeyType",
          "Post-quantum key type is disabled by the PostQuantumSshKeys feature flag",
          "sshKeyTypeNotAvailable",
        );

        return null;
      }
    }

    if (DefaultSshImportPromptService.LEGACY_PEM_HEADER.test(key.trimStart())) {
      this.toastService.showToast({
        variant: "warning",
        title: "",
        message: this.i18nService.t("sshKeyOutdatedFormatWarning"),
      });
    }

    return new SshKeyData(
      new SshKeyApi({
        privateKey: parsedKey!.privateKey,
        publicKey: parsedKey!.publicKey,
        keyFingerprint: parsedKey!.fingerprint,
      }),
    );
  }

  /**
   * Logs the failure to the app log and hands the matching localized message to the caller.
   * Without a caller to show it, the message is shown as a toast instead.
   *
   * Only the variant and an optional non-sensitive reason are logged — never the key itself.
   */
  private reportImportFailure(
    onFailure: SshImportFailureHandler | undefined,
    variant: string,
    reason?: string,
    i18nKey?: string,
  ) {
    this.logService.error(`SSH key import failed: ${reason ?? variant}`);

    const message = this.i18nService.t(i18nKey ?? this.sshImportErrorVariantToI18nKey(variant));
    if (onFailure == null) {
      this.toastService.showToast({ variant: "error", title: "", message });
      return;
    }
    onFailure(message);
  }

  private sshImportErrorVariantToI18nKey(variant: string): string {
    switch (variant) {
      case "Parsing":
        return "invalidSshKey";
      case "UnsupportedKeyType":
        return "sshKeyTypeUnsupported";
      case "PasswordRequired":
      case "WrongPassword":
        return "sshKeyWrongPassword";
      default:
        return "errorOccurred";
    }
  }

  private async getSshKeyPassword(): Promise<string | undefined> {
    const dialog = this.dialogService.open<string>(SshKeyPasswordPromptComponent, {
      ariaModal: true,
    });

    return await firstValueFrom(dialog.closed);
  }
}
