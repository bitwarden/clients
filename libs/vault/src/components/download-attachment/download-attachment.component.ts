import { CommonModule } from "@angular/common";
import { ChangeDetectionStrategy, Component, computed, input } from "@angular/core";

import { JslibModule } from "@bitwarden/angular/jslib.module";
import { FileDownloadService } from "@bitwarden/common/platform/abstractions/file-download/file-download.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { EmergencyAccessId } from "@bitwarden/common/types/guid";
import { AttachmentView } from "@bitwarden/common/vault/models/view/attachment.view";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { AsyncActionsModule, IconButtonModule, ToastService } from "@bitwarden/components";

import {
  AttachmentContentService,
  AttachmentContentUnavailableError,
} from "../../services/attachment-content.service";

@Component({
  selector: "app-download-attachment",
  templateUrl: "./download-attachment.component.html",
  imports: [AsyncActionsModule, CommonModule, JslibModule, IconButtonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DownloadAttachmentComponent {
  /** Attachment to download */
  readonly attachment = input.required<AttachmentView>();

  /** The cipher associated with the attachment */
  readonly cipher = input.required<CipherView>();

  /** When in view mode, we will want to check for the master password reprompt */
  readonly checkPwReprompt = input<boolean>(false);

  /** Required for fetching attachment data when viewed from cipher via emergency access */
  readonly emergencyAccessId = input<EmergencyAccessId>();

  /** When owners/admins can manage all items and when accessing from the admin console, use the admin endpoint */
  readonly admin = input<boolean>(false);

  constructor(
    private readonly i18nService: I18nService,
    private readonly fileDownloadService: FileDownloadService,
    private readonly toastService: ToastService,
    private readonly attachmentContentService: AttachmentContentService,
  ) {}

  protected readonly isDecryptionFailure = computed(() => this.attachment().hasDecryptionError);

  /** Download the attachment */
  readonly download = async () => {
    const attachment = this.attachment();

    let decBuf: Uint8Array;
    try {
      decBuf = await this.attachmentContentService.getDecryptedContent(this.cipher(), attachment, {
        admin: this.admin(),
        emergencyAccessId: this.emergencyAccessId(),
      });
    } catch (e) {
      if (e instanceof AttachmentContentUnavailableError) {
        this.showErrorToast();
        return;
      }
      throw e;
    }

    try {
      this.fileDownloadService.download({
        fileName: attachment.fileName!,
        blobData: decBuf as BlobPart,
      });
    } catch {
      this.showErrorToast();
    }
  };

  private showErrorToast() {
    this.toastService.showToast({
      variant: "error",
      message: this.i18nService.t("errorOccurred"),
    });
  }
}
