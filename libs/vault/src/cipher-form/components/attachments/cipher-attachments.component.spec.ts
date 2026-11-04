// ResizeObserver is not available in jsdom
globalThis.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

import { ChangeDetectionStrategy, Component, input } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { mock } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { OrganizationUserType } from "@bitwarden/common/admin-console/enums";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { buildTestOrganization } from "@bitwarden/common/spec";
import { CipherId, OrganizationId, UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { CipherType } from "@bitwarden/common/vault/enums";
import { CipherResponse } from "@bitwarden/common/vault/models/response/cipher.response";
import { AttachmentView } from "@bitwarden/common/vault/models/view/attachment.view";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { CipherAuthorizationService } from "@bitwarden/common/vault/services/cipher-authorization.service";
import { ButtonComponent, ToastService } from "@bitwarden/components";

import { DownloadAttachmentComponent } from "../../..";
import { FakeAccountService, mockAccountServiceWith } from "../../../../../common/spec";

import { CipherAttachmentsComponent } from "./cipher-attachments.component";
import { DeleteAttachmentComponent } from "./delete-attachment/delete-attachment.component";

@Component({
  selector: "app-download-attachment",
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class MockDownloadAttachmentComponent {
  readonly attachment = input<AttachmentView>();
  readonly cipher = input<CipherView>();
  readonly admin = input<boolean>(false);
}

describe("CipherAttachmentsComponent", () => {
  let component: CipherAttachmentsComponent;
  let fixture: ComponentFixture<CipherAttachmentsComponent>;
  let submitBtnFixture: ComponentFixture<ButtonComponent>;
  const showToast = jest.fn();
  const cipherView = {
    id: "5555-444-3333",
    type: CipherType.Login,
    name: "Test Login",
    login: {
      username: "username",
      password: "password",
    },
    edit: true,
  } as CipherView;

  const cipherDomain = {};

  const organization = buildTestOrganization({
    id: "org-123" as OrganizationId,
    type: OrganizationUserType.Admin,
    allowAdminAccessToAllCollectionItems: true,
  });

  const cipherServiceGet = jest.fn().mockResolvedValue(cipherDomain);
  const cipherServiceDecrypt = jest.fn().mockResolvedValue(cipherView);
  const saveAttachmentWithServer = jest.fn().mockResolvedValue(cipherDomain);

  const apiService = mock<ApiService>();
  const cipherAuthorizationService = mock<CipherAuthorizationService>();
  const mockUserId = Utils.newGuid() as UserId;
  const accountService: FakeAccountService = mockAccountServiceWith(mockUserId);
  const organizations$ = new BehaviorSubject<Organization[]>([organization]);

  beforeEach(async () => {
    cipherServiceGet.mockClear();
    cipherServiceDecrypt.mockClear().mockResolvedValue(cipherView);
    showToast.mockClear();
    saveAttachmentWithServer.mockClear().mockResolvedValue(cipherDomain);
    apiService.getFullCipherDetails.mockClear();
    cipherAuthorizationService.canDeleteCipher$.mockReset().mockReturnValue(of(true));

    await TestBed.configureTestingModule({
      imports: [CipherAttachmentsComponent],
      providers: [
        {
          provide: CipherService,
          useValue: {
            organization,
            get: cipherServiceGet,
            saveAttachmentWithServer,
            decrypt: cipherServiceDecrypt,
          },
        },
        {
          provide: ToastService,
          useValue: {
            showToast,
          },
        },
        { provide: I18nService, useValue: { t: (key: string) => key } },
        { provide: LogService, useValue: mock<LogService>() },
        { provide: PlatformUtilsService, useValue: mock<PlatformUtilsService>() },
        {
          provide: AccountService,
          useValue: accountService,
        },
        {
          provide: ApiService,
          useValue: apiService,
        },
        {
          provide: CipherAuthorizationService,
          useValue: cipherAuthorizationService,
        },
        {
          provide: OrganizationService,
          useValue: {
            organizations$: () => organizations$.asObservable(),
          },
        },
      ],
    })
      .overrideComponent(CipherAttachmentsComponent, {
        remove: {
          imports: [DownloadAttachmentComponent],
        },
        add: {
          imports: [MockDownloadAttachmentComponent],
        },
      })
      .compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(CipherAttachmentsComponent);
    component = fixture.componentInstance;
    submitBtnFixture = TestBed.createComponent(ButtonComponent);

    fixture.componentRef.setInput("cipherId", "5555-444-3333" as CipherId);
    fixture.componentRef.setInput("submitBtn", submitBtnFixture.componentInstance);
    fixture.detectChanges();
  });

  /**
   * Helper to wait for the async initialization effect to complete
   */
  async function waitForInitialization(): Promise<void> {
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it("fetches cipherView using `cipherId`", async () => {
    await waitForInitialization();

    expect(cipherServiceGet).toHaveBeenCalledWith("5555-444-3333", mockUserId);
  });

  it("sets testids for automation testing", async () => {
    const attachment = {
      id: "1234-5678",
      fileName: "test file.txt",
      sizeName: "244.2 KB",
    } as AttachmentView;

    const cipherWithAttachments = { ...cipherView, attachments: [attachment] };
    cipherServiceDecrypt.mockResolvedValue(cipherWithAttachments);

    // Create fresh fixture to pick up the mock
    fixture = TestBed.createComponent(CipherAttachmentsComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput("cipherId", "5555-444-3333" as CipherId);
    fixture.detectChanges();

    await waitForInitialization();

    const fileName = fixture.debugElement.query(By.css('[data-testid="file-name"]'));
    const fileSize = fixture.debugElement.query(By.css('[data-testid="file-size"]'));

    expect(fileName.nativeElement.querySelector("[aria-label]").getAttribute("aria-label")).toEqual(
      attachment.fileName,
    );
    expect(fileSize.nativeElement.textContent.trim()).toEqual(attachment.sizeName);
  });

  describe("bitSubmit", () => {
    it("updates sets initial state of the submit button", async () => {
      // Create fresh fixture to properly test initial state
      submitBtnFixture = TestBed.createComponent(ButtonComponent);
      submitBtnFixture.componentInstance.disabled.set(undefined as unknown as boolean);

      fixture = TestBed.createComponent(CipherAttachmentsComponent);
      component = fixture.componentInstance;
      fixture.componentRef.setInput("submitBtn", submitBtnFixture.componentInstance);
      fixture.componentRef.setInput("cipherId", "5555-444-3333" as CipherId);
      fixture.detectChanges();

      await waitForInitialization();

      expect(submitBtnFixture.componentInstance.disabled()).toBe(true);
    });
  });

  describe("attachmentForm", () => {
    let file: File;

    beforeEach(() => {
      const nonEditableCipherView = { ...cipherView, edit: false };
      cipherServiceDecrypt.mockResolvedValue(nonEditableCipherView);
      fixture.detectChanges();

      submitBtnFixture.componentInstance.disabled.set(undefined as unknown as boolean);
      file = new File([""], "attachment.txt", { type: "text/plain" });

      // Set the file via the reactive form control (CVA writes it back to bit-file-upload)
      component.attachmentForm.controls.file.setValue(file);
      fixture.detectChanges();
    });

    it("sets value of `file` control when input changes", () => {
      expect(component.attachmentForm.controls.file.value?.name).toEqual(file.name);
    });

    it("updates disabled state of submit button", () => {
      expect(submitBtnFixture.componentInstance.disabled()).toBe(false);
    });
  });

  describe("submit", () => {
    describe("error", () => {
      it("shows error toast if no file is selected", async () => {
        await component.submit();

        expect(showToast).toHaveBeenCalledWith({
          variant: "error",
          title: "errorOccurred",
          message: "selectFile",
        });
      });

      it("shows error toast if file size is greater than 500MB", async () => {
        component.attachmentForm.controls.file.setValue({
          size: 524288001,
        } as File);

        await component.submit();

        expect(showToast).toHaveBeenCalledWith({
          variant: "error",
          title: "errorOccurred",
          message: "maxFileSize",
        });
      });

      it("shows error toast if file name matches an existing attachment", async () => {
        const attachment = {
          id: "1234-5678",
          fileName: "helloworld.txt",
          sizeName: "65 Bytes",
        } as AttachmentView;

        const cipherWithAttachments = { ...cipherView, attachments: [attachment] };
        cipherServiceDecrypt.mockResolvedValue(cipherWithAttachments);

        // Create fresh fixture to pick up the mock
        fixture = TestBed.createComponent(CipherAttachmentsComponent);
        component = fixture.componentInstance;
        fixture.componentRef.setInput("cipherId", "5555-444-3333" as CipherId);
        fixture.detectChanges();

        await waitForInitialization();

        component.attachmentForm.controls.file.setValue({
          name: "helloworld.txt",
          size: 65,
        } as File);

        await component.submit();

        expect(showToast).toHaveBeenCalledWith({
          variant: "error",
          title: "errorOccurred",
          message: "duplicateAttachmentNameError",
        });
      });

      it("shows error toast with server message when saveAttachmentWithServer fails", async () => {
        await waitForInitialization();

        const file = { size: 100 } as File;
        component.attachmentForm.controls.file.setValue(file);

        const serverError = new Error("Cipher has been modified by another client");
        saveAttachmentWithServer.mockRejectedValue(serverError);

        await component.submit();

        expect(showToast).toHaveBeenCalledWith({
          variant: "error",
          message: "Cipher has been modified by another client",
        });
      });

      it("shows error toast with fallback message when error has no message property", async () => {
        await waitForInitialization();

        const file = { size: 100 } as File;
        component.attachmentForm.controls.file.setValue(file);

        saveAttachmentWithServer.mockRejectedValue({ code: "UNKNOWN_ERROR" });

        await component.submit();

        expect(showToast).toHaveBeenCalledWith({
          variant: "error",
          message: "unexpectedError",
        });
      });

      it("shows error toast with string error message", async () => {
        await waitForInitialization();

        const file = { size: 100 } as File;
        component.attachmentForm.controls.file.setValue(file);

        saveAttachmentWithServer.mockRejectedValue("Network connection failed");

        await component.submit();

        expect(showToast).toHaveBeenCalledWith({
          variant: "error",
          message: "Network connection failed",
        });
      });
    });

    describe("success", () => {
      const file = { size: 524287999 } as File;

      async function setupWithOrganization(adminAccess: boolean): Promise<void> {
        // Create fresh fixture with organization set before cipherId
        organization.allowAdminAccessToAllCollectionItems = adminAccess;

        fixture = TestBed.createComponent(CipherAttachmentsComponent);
        component = fixture.componentInstance;
        submitBtnFixture = TestBed.createComponent(ButtonComponent);

        // Set organizationId BEFORE cipherId so the effect picks it up
        fixture.componentRef.setInput("organizationId", organization.id);
        fixture.componentRef.setInput("submitBtn", submitBtnFixture.componentInstance);
        fixture.componentRef.setInput("cipherId", "5555-444-3333" as CipherId);
        fixture.detectChanges();

        await waitForInitialization();
        component.attachmentForm.controls.file.setValue(file);
      }

      it("calls `saveAttachmentWithServer` with admin=false when admin permission is false for organization", async () => {
        await setupWithOrganization(false);

        await component.submit();

        expect(saveAttachmentWithServer).toHaveBeenCalledWith(
          cipherDomain,
          file,
          mockUserId,
          false,
          expect.objectContaining({ onProgress: expect.any(Function) }),
          false,
        );
      });

      it("calls `saveAttachmentWithServer` with admin=true when using admin API", async () => {
        await setupWithOrganization(true);
        fixture.componentRef.setInput("admin", true);

        await component.submit();

        expect(saveAttachmentWithServer).toHaveBeenCalledWith(
          cipherDomain,
          file,
          mockUserId,
          true,
          expect.objectContaining({ onProgress: expect.any(Function) }),
          false,
        );
      });

      it("defaults the legacy v1 upload option to off", async () => {
        await setupWithOrganization(false);

        expect(component.attachmentForm.controls.useLegacyV1Upload.value).toBe(false);
      });

      it("calls `saveAttachmentWithServer` with useLegacyV1Upload=true when the option is checked", async () => {
        await setupWithOrganization(false);
        component.attachmentForm.controls.useLegacyV1Upload.setValue(true);

        await component.submit();

        expect(saveAttachmentWithServer).toHaveBeenCalledWith(
          cipherDomain,
          file,
          mockUserId,
          false,
          expect.objectContaining({ onProgress: expect.any(Function) }),
          true,
        );
      });

      it("resets form control value after upload", async () => {
        await setupWithOrganization(true);

        await component.submit();

        expect(component.attachmentForm.controls.file.value).toBeNull();
      });

      it("shows success toast", async () => {
        await setupWithOrganization(true);

        await component.submit();

        expect(showToast).toHaveBeenCalledWith({
          variant: "success",
          message: "attachmentSaved",
        });
      });

      it('emits "onUploadSuccess"', async () => {
        await setupWithOrganization(true);

        const emitSpy = jest.spyOn(component.onUploadSuccess, "emit");

        await component.submit();

        expect(emitSpy).toHaveBeenCalled();
      });
    });

    describe("uploadProgress", () => {
      beforeEach(async () => {
        fixture = TestBed.createComponent(CipherAttachmentsComponent);
        component = fixture.componentInstance;
        fixture.componentRef.setInput("cipherId", "5555-444-3333" as CipherId);
        fixture.detectChanges();
        await waitForInitialization();
        component.attachmentForm.controls.file.setValue({ size: 100 } as File);
      });

      it("sets uploadProgress to 0 when upload starts", async () => {
        let progressAtStart: number | null = null;

        saveAttachmentWithServer.mockImplementation(() => {
          progressAtStart = component["uploadProgress"]();
          return Promise.resolve(cipherDomain);
        });

        await component.submit();

        expect(progressAtStart).toBe(0);
      });

      it("updates uploadProgress when onProgress callback is called", async () => {
        const progressValues: (number | null)[] = [];

        saveAttachmentWithServer.mockImplementation(
          (
            _: unknown,
            _file: unknown,
            _userId: unknown,
            _admin: unknown,
            options: { onProgress?: (percent: number) => void },
          ) => {
            options?.onProgress?.(25);
            progressValues.push(component["uploadProgress"]());

            options?.onProgress?.(75);
            progressValues.push(component["uploadProgress"]());

            return Promise.resolve(cipherDomain);
          },
        );

        await component.submit();

        expect(progressValues).toEqual([25, 75]);
      });

      it("sets uploadProgress to null in the finally block after a failed upload", async () => {
        saveAttachmentWithServer.mockRejectedValue(new Error("upload failed"));

        await component.submit();

        expect(component["uploadProgress"]()).toBeNull();
      });
    });

    describe("close", () => {
      async function setup(): Promise<void> {
        fixture = TestBed.createComponent(CipherAttachmentsComponent);
        component = fixture.componentInstance;
        submitBtnFixture = TestBed.createComponent(ButtonComponent);

        // Set organizationId BEFORE cipherId so the effect picks it up
        fixture.componentRef.setInput("organizationId", organization.id);
        fixture.componentRef.setInput("submitBtn", submitBtnFixture.componentInstance);
        fixture.componentRef.setInput("cipherId", "5555-444-3333" as CipherId);
        await waitForInitialization();
        const nonEditableCipherView = { ...cipherView, edit: false };
        cipherServiceDecrypt.mockResolvedValue(nonEditableCipherView);
        fixture.detectChanges();
      }

      it('emits "onCloseButtonPress"', async () => {
        await setup();
        const emitSpy = jest.spyOn(component.onCloseButtonPress, "emit");

        await component.submit();

        expect(emitSpy).toHaveBeenCalled();
      });
    });
  });

  describe("removeAttachment", () => {
    const attachment = { id: "1234-5678", fileName: "test.txt" } as AttachmentView;

    it("removes attachment from cipher", async () => {
      // Create a new fixture with cipher that has attachments
      const cipherWithAttachments = { ...cipherView, attachments: [attachment] };
      cipherServiceDecrypt.mockResolvedValue(cipherWithAttachments);

      // Create fresh fixture
      fixture = TestBed.createComponent(CipherAttachmentsComponent);
      component = fixture.componentInstance;
      fixture.componentRef.setInput("cipherId", "5555-444-3333" as CipherId);
      fixture.detectChanges();

      await waitForInitialization();

      // Verify attachment is rendered
      const attachmentsBefore = fixture.debugElement.queryAll(By.css('[data-testid="file-name"]'));
      expect(attachmentsBefore.length).toEqual(1);

      const deleteAttachmentComponent = fixture.debugElement.query(
        By.directive(DeleteAttachmentComponent),
      ).componentInstance as DeleteAttachmentComponent;

      deleteAttachmentComponent.onDeletionSuccess.emit();

      fixture.detectChanges();

      // After removal, there should be no attachments displayed
      const attachmentItems = fixture.debugElement.queryAll(By.css('[data-testid="file-name"]'));
      expect(attachmentItems.length).toEqual(0);
    });
  });

  describe("delete attachment visibility", () => {
    const attachment = { id: "1234-5678", fileName: "test.txt" } as AttachmentView;

    async function initialize(): Promise<void> {
      cipherServiceDecrypt.mockResolvedValue({ ...cipherView, attachments: [attachment] });
      fixture = TestBed.createComponent(CipherAttachmentsComponent);
      component = fixture.componentInstance;
      fixture.componentRef.setInput("cipherId", "5555-444-3333" as CipherId);
      fixture.detectChanges();
      await waitForInitialization();
    }

    it("shows the delete button when the user can delete the cipher", async () => {
      await initialize();

      expect(fixture.debugElement.query(By.directive(DeleteAttachmentComponent))).not.toBeNull();
    });

    it("hides the delete button when the user cannot delete the cipher", async () => {
      cipherAuthorizationService.canDeleteCipher$.mockReturnValue(of(false));

      await initialize();

      expect(fixture.debugElement.query(By.directive(DeleteAttachmentComponent))).toBeNull();
    });

    it("checks delete permission in the admin context when in the admin console", async () => {
      fixture = TestBed.createComponent(CipherAttachmentsComponent);
      fixture.componentRef.setInput("admin", true);
      fixture.componentRef.setInput("cipherId", "5555-444-3333" as CipherId);
      apiService.getCipherAdmin.mockResolvedValue(new CipherResponse({}));
      fixture.detectChanges();
      await waitForInitialization();

      expect(cipherAuthorizationService.canDeleteCipher$).toHaveBeenCalledWith(
        expect.anything(),
        true,
      );
    });
  });

  describe("PAM-gated cipher", () => {
    /** What local state holds for a gated cipher: stripped, and so carrying no attachments. */
    const strippedCipher = { id: "5555-444-3333", partialData: '{"name":"gated"}' };

    /** What the server releases under a valid active lease. */
    const fullCipherResponse = {
      id: "5555-444-3333",
      type: CipherType.Login,
      name: "2.aaa|bbb|ccc",
      creationDate: "2026-09-01T13:11:20.676Z",
      revisionDate: "2026-09-04T10:30:59.922Z",
      login: {},
      attachments: [{ id: "attachment-1", fileName: "2.ddd|eee|fff", size: "97" }],
    };

    /** Stand the component up fresh so the initialization effect picks the mocks up. */
    async function initialize(): Promise<void> {
      fixture = TestBed.createComponent(CipherAttachmentsComponent);
      component = fixture.componentInstance;
      fixture.componentRef.setInput("cipherId", "5555-444-3333" as CipherId);
      fixture.detectChanges();
      await waitForInitialization();
    }

    beforeEach(() => {
      cipherServiceGet.mockResolvedValue(strippedCipher);
    });

    afterEach(() => {
      cipherServiceGet.mockResolvedValue(cipherDomain);
    });

    it("reads the full cipher from the server rather than the stripped local copy", async () => {
      apiService.getFullCipherDetails.mockResolvedValue(fullCipherResponse as never);

      await initialize();

      expect(apiService.getFullCipherDetails).toHaveBeenCalledWith("5555-444-3333");
      // Decrypting the stripped copy would show no attachments.
      expect(cipherServiceDecrypt).toHaveBeenCalledWith(
        expect.objectContaining({ partialData: undefined }),
        mockUserId,
      );
    });

    it("keeps the stripped copy when the server withholds the full one anyway", async () => {
      // No lease covers the cipher, so the read comes back stripped a second time.
      apiService.getFullCipherDetails.mockResolvedValue({
        ...fullCipherResponse,
        partialData: '{"name":"gated"}',
      } as never);

      await initialize();

      expect(cipherServiceDecrypt).toHaveBeenCalledWith(strippedCipher, mockUserId);
    });

    it("keeps the stripped copy when the read fails", async () => {
      apiService.getFullCipherDetails.mockRejectedValue(new Error("network"));

      await initialize();

      expect(cipherServiceDecrypt).toHaveBeenCalledWith(strippedCipher, mockUserId);
    });
  });
});
