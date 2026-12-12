import { ChangeDetectionStrategy, Component, computed, input, resource } from "@angular/core";

import { EmergencyAccessId } from "@bitwarden/common/types/guid";
import { AttachmentView } from "@bitwarden/common/vault/models/view/attachment.view";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { ItemModule } from "@bitwarden/components";

import { AttachmentContentService } from "../../services/attachment-content.service";
import { getImageMimeType, MAX_IMAGE_PREVIEW_BYTES } from "../../utils/attachment-image";

/**
 * Returns true when the attachment is an image small enough to be previewed inline.
 */
export function isPreviewableImage(attachment: AttachmentView): boolean {
  return (
    !attachment.hasDecryptionError &&
    getImageMimeType(attachment.fileName) != null &&
    attachment.fileSize <= MAX_IMAGE_PREVIEW_BYTES
  );
}

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/**
 * Renders an image attachment inline as an item in a `bit-item-group`. Renders nothing while the
 * image loads or if it cannot be fetched, decrypted or decoded; the download action on the
 * attachment row stays available either way.
 *
 * A `data:` URL is used rather than a `blob:` URL because the web vault CSP only allows `data:`
 * for `img-src`.
 */
@Component({
  selector: "app-attachment-image-preview",
  imports: [ItemModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // Keep this wrapper out of the accessibility tree so the `bit-item` stays a child of the list.
  host: { class: "tw-contents", role: "none" },
  template: `
    @if (src(); as src) {
      <bit-item>
        <div class="tw-flex tw-w-full tw-justify-center tw-p-3">
          <img
            [src]="src"
            [alt]="attachment().fileName"
            class="tw-max-h-80 tw-max-w-full tw-rounded tw-object-contain"
            data-testid="attachment-image"
          />
        </div>
      </bit-item>
    }
  `,
})
export class AttachmentImagePreviewComponent {
  readonly cipher = input.required<CipherView>();
  readonly attachment = input.required<AttachmentView>();
  readonly admin = input<boolean>(false);
  readonly emergencyAccessId = input<EmergencyAccessId>();

  private readonly image = resource({
    params: () => ({
      cipher: this.cipher(),
      attachment: this.attachment(),
      admin: this.admin(),
      emergencyAccessId: this.emergencyAccessId(),
    }),
    loader: async ({ params: { cipher, attachment, admin, emergencyAccessId } }) => {
      try {
        const content = await this.attachmentContentService.getDecryptedContent(
          cipher,
          attachment,
          { admin, emergencyAccessId },
        );
        const type = getImageMimeType(attachment.fileName)!;
        return await readAsDataUrl(new Blob([content as BlobPart], { type }));
      } catch {
        return undefined;
      }
    },
  });

  protected readonly src = computed(() => this.image.value());

  constructor(private readonly attachmentContentService: AttachmentContentService) {}
}
