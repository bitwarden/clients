import { Injectable } from "@angular/core";
import { firstValueFrom } from "rxjs";

import { StateProvider } from "@bitwarden/common/platform/state";
import { CipherId, EmergencyAccessId, UserId } from "@bitwarden/common/types/guid";
import { CipherSdkService } from "@bitwarden/common/vault/abstractions/cipher-sdk.service";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { AttachmentView } from "@bitwarden/common/vault/models/view/attachment.view";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import {
  isCipherAdminGetAttachmentDownloadUrlError,
  isCipherGetAttachmentDownloadUrlError,
} from "@bitwarden/sdk-internal";

export type AttachmentContentOptions = {
  /** Use the admin endpoint, for owners/admins accessing from the admin console. */
  admin?: boolean;
  /** Required for fetching attachment data when the cipher is viewed via emergency access. */
  emergencyAccessId?: EmergencyAccessId;
};

/** The attachment content could not be fetched or decrypted. */
export class AttachmentContentUnavailableError extends Error {}

/**
 * Fetches and decrypts the content of a cipher attachment.
 */
@Injectable({ providedIn: "root" })
export class AttachmentContentService {
  constructor(
    private readonly stateProvider: StateProvider,
    private readonly cipherService: CipherService,
    private readonly cipherSdkService: CipherSdkService,
  ) {}

  /**
   * @throws {AttachmentContentUnavailableError} when the content cannot be fetched or decrypted.
   */
  async getDecryptedContent(
    cipher: CipherView,
    attachment: AttachmentView,
    options: AttachmentContentOptions = {},
  ): Promise<Uint8Array> {
    if (!attachment.id || !attachment.fileName) {
      throw new AttachmentContentUnavailableError();
    }

    const userId = await firstValueFrom(this.stateProvider.activeUserId$);
    if (!userId) {
      throw new AttachmentContentUnavailableError();
    }

    const url = await this.fetchUrl(cipher.id, attachment, userId, options);
    if (!url) {
      throw new AttachmentContentUnavailableError();
    }

    const response = await fetch(new Request(url, { cache: "no-store" }));
    if (response.status !== 200) {
      throw new AttachmentContentUnavailableError();
    }

    try {
      return await this.cipherService.getDecryptedAttachmentBuffer(
        cipher.id as CipherId,
        attachment,
        response,
        userId,
        // When the emergency access ID is present, the cipher is being viewed via emergency access.
        // Force legacy decryption in these cases.
        Boolean(options.emergencyAccessId),
      );
    } catch {
      throw new AttachmentContentUnavailableError();
    }
  }

  private async fetchUrl(
    cipherId: string,
    attachment: AttachmentView,
    userId: UserId,
    options: AttachmentContentOptions,
  ): Promise<string | undefined> {
    if (!attachment.id) {
      return undefined;
    }

    try {
      return await this.cipherSdkService.getAttachmentDownloadUrl(
        cipherId as CipherId,
        attachment.id,
        userId,
        this.sdkOptions(options),
      );
    } catch (e) {
      if (
        (isCipherAdminGetAttachmentDownloadUrlError(e) ||
          isCipherGetAttachmentDownloadUrlError(e)) &&
        e.variant === "NotFound"
      ) {
        return attachment.url;
      }
      throw e;
    }
  }

  private sdkOptions(
    options: AttachmentContentOptions,
  ): { asAdmin?: boolean; emergencyAccessId?: EmergencyAccessId } | undefined {
    if (options.admin) {
      return { asAdmin: true };
    }
    if (options.emergencyAccessId) {
      return { emergencyAccessId: options.emergencyAccessId };
    }
    return undefined;
  }
}
