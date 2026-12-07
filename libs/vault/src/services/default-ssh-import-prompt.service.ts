import { Injectable } from "@angular/core";
import { firstValueFrom } from "rxjs";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { SshKeyApi } from "@bitwarden/common/vault/models/api/ssh-key.api";
import { SshKeyData } from "@bitwarden/common/vault/models/data/ssh-key.data";
import { DialogService, ToastService } from "@bitwarden/components";
import { SshKeyPasswordPromptComponent } from "@bitwarden/importer-ui";
import { import_ssh_key, SshKeyImportError, SshKeyView } from "@bitwarden/sdk-internal";

import { SshImportPromptService } from "./ssh-import-prompt.service";

/**
 * Used to import ssh keys and prompt for their password.
 */
@Injectable()
export class DefaultSshImportPromptService implements SshImportPromptService {
  /** Key types that prompt a warning before import. */
  private static readonly OUTDATED_KEY_TYPES = ["ssh-ed25519", "ecdsa-sha2-nistp256"];

  constructor(
    private dialogService: DialogService,
    private toastService: ToastService,
    private platformUtilsService: PlatformUtilsService,
    private i18nService: I18nService,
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
        this.reportImportFailure(error.variant);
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
            this.reportImportFailure(error.variant);
            return null;
          }
        }
      }
    }

    if (this.isOutdatedKeyType(parsedKey!.publicKey) && !(await this.confirmOutdatedImport())) {
      return null;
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

  /**
   * Logs the failure to the app log and shows the matching localized toast.
   *
   * Only the variant is logged — never the key itself.
   */
  private reportImportFailure(variant: string) {
    this.logService.error(`SSH key import failed: ${variant}`);

    this.toastService.showToast({
      variant: "error",
      title: "",
      message: this.i18nService.t(this.sshImportErrorVariantToI18nKey(variant)),
    });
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

  /** Matches the public key's type, e.g. `ssh-ed25519` in `ssh-ed25519 AAAA... comment`. */
  private isOutdatedKeyType(publicKey: string): boolean {
    const keyType = publicKey.split(" ")[0];
    return DefaultSshImportPromptService.OUTDATED_KEY_TYPES.includes(keyType);
  }

  private async confirmOutdatedImport(): Promise<boolean> {
    return await this.dialogService.openSimpleDialog({
      title: { key: "sshKeyOutdatedType" },
      content: { key: "sshKeyOutdatedTypeDesc" },
      type: "warning",
    });
  }

  private async getSshKeyPassword(): Promise<string | undefined> {
    const dialog = this.dialogService.open<string>(SshKeyPasswordPromptComponent, {
      ariaModal: true,
    });

    return await firstValueFrom(dialog.closed);
  }
}
