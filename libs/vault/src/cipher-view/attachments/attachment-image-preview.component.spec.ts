import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { mock } from "jest-mock-extended";

import { AttachmentView } from "@bitwarden/common/vault/models/view/attachment.view";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";

import {
  AttachmentContentService,
  AttachmentContentUnavailableError,
} from "../../services/attachment-content.service";
import { MAX_IMAGE_PREVIEW_BYTES } from "../../utils/attachment-image";

import {
  AttachmentImagePreviewComponent,
  isPreviewableImage,
} from "./attachment-image-preview.component";

function createAttachment(fileName: string, size = "1234") {
  const attachment = new AttachmentView();
  attachment.id = "attachment-id";
  attachment.fileName = fileName;
  attachment.size = size;
  return attachment;
}

describe("isPreviewableImage", () => {
  it("accepts images", () => {
    expect(isPreviewableImage(createAttachment("photo.jpg"))).toBe(true);
  });

  it("rejects non-images", () => {
    expect(isPreviewableImage(createAttachment("notes.pdf"))).toBe(false);
  });

  it("rejects images over the size limit", () => {
    expect(
      isPreviewableImage(createAttachment("photo.jpg", `${MAX_IMAGE_PREVIEW_BYTES + 1}`)),
    ).toBe(false);
  });

  it("rejects attachments that failed to decrypt", () => {
    const attachment = createAttachment("photo.jpg");
    attachment.hasDecryptionError = true;
    expect(isPreviewableImage(attachment)).toBe(false);
  });
});

describe("AttachmentImagePreviewComponent", () => {
  let fixture: ComponentFixture<AttachmentImagePreviewComponent>;
  const attachmentContentService = mock<AttachmentContentService>();
  const cipher = { id: "cipher-id" } as CipherView;

  beforeEach(async () => {
    attachmentContentService.getDecryptedContent.mockReset();

    await TestBed.configureTestingModule({
      imports: [AttachmentImagePreviewComponent],
      providers: [{ provide: AttachmentContentService, useValue: attachmentContentService }],
    }).compileComponents();

    fixture = TestBed.createComponent(AttachmentImagePreviewComponent);
    fixture.componentRef.setInput("cipher", cipher);
  });

  async function render(attachment: AttachmentView) {
    fixture.componentRef.setInput("attachment", attachment);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it("renders the decrypted image", async () => {
    attachmentContentService.getDecryptedContent.mockResolvedValue(new Uint8Array([1, 2, 3]));

    await render(createAttachment("photo.png"));

    const img = fixture.debugElement.query(By.css("img"));
    expect(img.nativeElement.getAttribute("src")).toMatch(/^data:image\/png;base64,/);
    expect(img.nativeElement.getAttribute("alt")).toBe("photo.png");
  });

  it("passes the access options to the content service", async () => {
    attachmentContentService.getDecryptedContent.mockResolvedValue(new Uint8Array([1]));
    fixture.componentRef.setInput("admin", true);
    fixture.componentRef.setInput("emergencyAccessId", "ea-id");
    const attachment = createAttachment("photo.png");

    await render(attachment);

    expect(attachmentContentService.getDecryptedContent).toHaveBeenCalledWith(cipher, attachment, {
      admin: true,
      emergencyAccessId: "ea-id",
    });
  });

  it("renders nothing when the content is unavailable", async () => {
    attachmentContentService.getDecryptedContent.mockRejectedValue(
      new AttachmentContentUnavailableError(),
    );

    await render(createAttachment("photo.png"));

    expect(fixture.debugElement.query(By.css("img"))).toBeNull();
  });
});
