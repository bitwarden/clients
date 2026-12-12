import { ChangeDetectorRef } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { ReactiveFormsModule } from "@angular/forms";
import { By } from "@angular/platform-browser";
import { mock } from "jest-mock-extended";
import { Observable, of } from "rxjs";

import { ViewCacheService } from "@bitwarden/angular/platform/view-cache";
import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { CipherArchiveService } from "@bitwarden/common/vault/abstractions/cipher-archive.service";
import { RestrictedCipherWriteError } from "@bitwarden/common/vault/abstractions/cipher.service";
import { Cipher } from "@bitwarden/common/vault/models/domain/cipher";
import { AttachmentView } from "@bitwarden/common/vault/models/view/attachment.view";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { Fido2CredentialView } from "@bitwarden/common/vault/models/view/fido2-credential.view";
import { ToastService } from "@bitwarden/components";

import { CipherFormConfig } from "../abstractions/cipher-form-config.service";
import { CipherFormService } from "../abstractions/cipher-form.service";
import { CipherFormCacheService } from "../services/default-cipher-form-cache.service";

import { CipherFormComponent } from "./cipher-form.component";

describe("CipherFormComponent", () => {
  let component: CipherFormComponent;
  let fixture: ComponentFixture<CipherFormComponent>;

  const decryptCipher = jest.fn().mockResolvedValue(new CipherView());

  const mockAccountService = mock<AccountService>();
  const mockCipherArchiveService = mock<CipherArchiveService>();
  const mockAddEditFormService = { saveCipher: jest.fn(), decryptCipher };

  beforeEach(async () => {
    decryptCipher.mockClear();

    await TestBed.configureTestingModule({
      imports: [CipherFormComponent, ReactiveFormsModule],
      providers: [
        { provide: ChangeDetectorRef, useValue: {} },
        { provide: I18nService, useValue: { t: (key: string) => key } },
        { provide: ToastService, useValue: { showToast: jest.fn() } },
        { provide: CipherFormService, useValue: mockAddEditFormService },
        {
          provide: CipherFormCacheService,
          useValue: { init: jest.fn(), getCachedCipherView: jest.fn(), clearCache: jest.fn() },
        },
        {
          provide: ViewCacheService,
          useValue: {
            signal: jest.fn(() => {
              const signalFn = (): any => null;
              signalFn.set = jest.fn();
              return signalFn;
            }),
          },
        },
        { provide: ConfigService, useValue: mock<ConfigService>() },
        { provide: AccountService, useValue: mockAccountService },
        { provide: CipherArchiveService, useValue: mockCipherArchiveService },
      ],
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(CipherFormComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it("should create the component", () => {
    expect(component).toBeTruthy();
  });

  describe("submit", () => {
    beforeEach(() => {
      component.config = {
        mode: "edit",
        organizationDataOwnershipDisabled: true,
      } as CipherFormConfig;

      component["updatedCipherView"] = new CipherView();
      component["updatedCipherView"].archivedDate = new Date();
    });

    it("should remove archivedDate when user cannot archive and cipher is archived", async () => {
      mockAccountService.activeAccount$ = of({ id: "user-id" }) as Observable<Account | null>;
      mockCipherArchiveService.userCanArchive$.mockReturnValue(of(false));
      mockAddEditFormService.saveCipher = jest.fn().mockResolvedValue(new CipherView());

      const originalArchivedDate = component["updatedCipherView"]?.archivedDate;
      expect(originalArchivedDate).not.toBeNull();

      await component.submit();

      expect(component["updatedCipherView"]?.archivedDate).toBeNull();
      expect(mockCipherArchiveService.userCanArchive$).toHaveBeenCalledWith("user-id");
    });

    it("shows an error toast and aborts when the policy applies but there are no eligible orgs", async () => {
      component.config = {
        mode: "add",
        organizationDataOwnershipDisabled: false,
        organizations: [],
      } as unknown as CipherFormConfig;

      const toastService = TestBed.inject(ToastService);
      const showToast = jest.spyOn(toastService, "showToast");
      mockAddEditFormService.saveCipher = jest.fn();
      const cipherSavedSpy = jest.fn();
      component.cipherSaved.subscribe(cipherSavedSpy);

      await component.submit();

      expect(showToast).toHaveBeenCalledWith({
        variant: "error",
        message: "cannotSaveItemNoConfirmedOrgs",
      });
      expect(mockAddEditFormService.saveCipher).not.toHaveBeenCalled();
      expect(cipherSavedSpy).not.toHaveBeenCalled();
    });

    it("shows the generic message and stays in the form when a restricted change is refused", async () => {
      mockAccountService.activeAccount$ = of({ id: "user-id" }) as Observable<Account | null>;
      mockCipherArchiveService.userCanArchive$.mockReturnValue(of(true));
      mockAddEditFormService.saveCipher = jest
        .fn()
        .mockRejectedValue(new RestrictedCipherWriteError());
      const showToast = jest.spyOn(TestBed.inject(ToastService), "showToast");
      const cipherSavedSpy = jest.fn();
      component.cipherSaved.subscribe(cipherSavedSpy);

      await component.submit();

      expect(showToast).toHaveBeenCalledWith({
        variant: "error",
        message: "restrictedItemChangeRefused",
      });
      expect(cipherSavedSpy).not.toHaveBeenCalled();
    });

    it("rethrows other save errors", async () => {
      mockAccountService.activeAccount$ = of({ id: "user-id" }) as Observable<Account | null>;
      mockCipherArchiveService.userCanArchive$.mockReturnValue(of(true));
      mockAddEditFormService.saveCipher = jest.fn().mockRejectedValue(new Error("server error"));

      await expect(component.submit()).rejects.toThrow("server error");
    });
  });

  describe("organizationId$", () => {
    it("emits each change of the owning organization", () => {
      const emitted: (string | null)[] = [];
      component["updatedCipherView"] = new CipherView();
      component.organizationId$.subscribe((organizationId) => emitted.push(organizationId));

      const setOwner = (organizationId: string | null) =>
        component.patchCipher((cipher) => {
          cipher.organizationId = organizationId;
          return cipher;
        });
      setOwner("org-id");
      setOwner("org-id");
      setOwner(null);

      expect(emitted).toEqual([null, "org-id", null]);
    });
  });

  describe("website", () => {
    it("should return null if updatedCipherView is null", () => {
      component["updatedCipherView"] = null as any;
      expect(component.website).toBeNull();
    });

    it("should return null if updatedCipherView.login is undefined", () => {
      component["updatedCipherView"] = new CipherView();
      component["updatedCipherView"].login = undefined as any;
      expect(component.website).toBeNull();
    });

    it("should return null if updatedCipherView.login is null", () => {
      component["updatedCipherView"] = new CipherView();
      component["updatedCipherView"].login = null as any;
      expect(component.website).toBeNull();
    });

    it("should return null if updatedCipherView.login.uris is undefined", () => {
      component["updatedCipherView"] = new CipherView();
      component["updatedCipherView"].login = { uris: undefined } as any;
      expect(component.website).toBeNull();
    });

    it("should return null if updatedCipherView.login.uris is null", () => {
      component["updatedCipherView"] = new CipherView();
      component["updatedCipherView"].login = { uris: null } as any;
      expect(component.website).toBeNull();
    });

    it("should return null if updatedCipherView.login.uris is an empty array", () => {
      component["updatedCipherView"] = new CipherView();
      component["updatedCipherView"].login = { uris: [] } as any;
      expect(component.website).toBeNull();
    });

    it("should return updatedCipherView if login.uris contains at least one URI", () => {
      component["updatedCipherView"] = new CipherView();
      component["updatedCipherView"].login = { uris: [{ uri: "https://example.com" }] } as any;
      expect(component.website).toEqual("https://example.com");
    });

    it("skips desktop app URIs and returns the first website", () => {
      component["updatedCipherView"] = new CipherView();
      component["updatedCipherView"].login = {
        uris: [
          { uri: "desktopapp://autotype?version=1.0.0&data=e30" },
          { uri: "desktopapp://" },
          { uri: "https://example.com" },
        ],
      } as any;
      expect(component.website).toEqual("https://example.com");
    });

    it("returns null when every URI is a desktop app URI", () => {
      component["updatedCipherView"] = new CipherView();
      component["updatedCipherView"].login = {
        uris: [{ uri: "desktopapp://autotype?version=1.0.0&data=e30" }, { uri: "DESKTOPAPP://" }],
      } as any;
      expect(component.website).toBeNull();
    });

    it("still returns mobile app URIs", () => {
      component["updatedCipherView"] = new CipherView();
      component["updatedCipherView"].login = {
        uris: [{ uri: "androidapp://com.example" }, { uri: "https://example.com" }],
      } as any;
      expect(component.website).toEqual("androidapp://com.example");
    });
  });

  describe("clone", () => {
    const cipherView = new CipherView();
    cipherView.id = "test-id";
    cipherView.key = "existingCipherKey" as any;
    cipherView.login.fido2Credentials = [new Fido2CredentialView()];
    cipherView.attachments = [new AttachmentView()];

    beforeEach(() => {
      component.config = {
        mode: "clone",
        originalCipher: new Cipher(),
      } as CipherFormConfig;

      decryptCipher.mockResolvedValue(cipherView);
    });

    it("clears id on updatedCipherView", async () => {
      await component.ngOnInit();

      expect(component["updatedCipherView"]?.id).toBeNull();
    });

    it("clears key on updatedCipherView so a new cipher key is generated", async () => {
      await component.ngOnInit();

      expect(component["updatedCipherView"]?.key).toBeUndefined();
    });

    it("clears fido2Credentials on updatedCipherView", async () => {
      await component.ngOnInit();

      expect(component["updatedCipherView"]?.login.fido2Credentials).toBeNull();
    });

    it("clears attachments on updatedCipherView", async () => {
      await component.ngOnInit();

      expect(component["updatedCipherView"]?.attachments).toEqual([]);
    });

    it("does not clear archiveDate on updatedCipherView", async () => {
      cipherView.archivedDate = new Date();
      decryptCipher.mockResolvedValue(cipherView);

      await component.ngOnInit();

      expect(component["updatedCipherView"]?.archivedDate).toBe(cipherView.archivedDate);
    });
  });

  describe("setInitialCipherFromCache", () => {
    it("keeps the fresh revisionDate and attachments when restoring a cached edit", async () => {
      const freshCipher = new CipherView();
      freshCipher.id = "test-id";
      freshCipher.name = "fresh name";
      freshCipher.revisionDate = new Date("2026-10-23T12:00:00Z");
      freshCipher.attachments = [];

      const cachedCipher = new CipherView();
      cachedCipher.id = "test-id";
      cachedCipher.name = "edited name";
      cachedCipher.revisionDate = new Date("2026-10-22T12:00:00Z");
      cachedCipher.attachments = [new AttachmentView()];

      decryptCipher.mockResolvedValue(freshCipher);
      jest
        .spyOn(component["cipherFormCacheService"], "getCachedCipherView")
        .mockReturnValue(cachedCipher);
      component.config = { mode: "edit", originalCipher: new Cipher() } as CipherFormConfig;

      await component.ngOnInit();

      expect(component["updatedCipherView"].name).toBe("edited name");
      expect(component["updatedCipherView"].revisionDate).toEqual(freshCipher.revisionDate);
      expect(component["updatedCipherView"].attachments).toEqual([]);
    });
  });

  describe("enableFormFields", () => {
    beforeEach(() => {
      // disable the form so enabling occurs
      component.disableFormFields();
    });

    it("only enables the form when it is disabled", () => {
      jest.spyOn(component["cipherForm"], "enable");
      component.enableFormFields();

      expect(component["cipherForm"].enable).toHaveBeenCalled();

      component.enableFormFields();
      component.enableFormFields();

      // enable is only called once
      expect(component["cipherForm"].enable).toHaveBeenCalledTimes(1);
    });

    it("emits formStatusChange$", (done) => {
      component.formStatusChange$.subscribe((status) => {
        expect(status).toBe("enabled");
        done();
      });

      component.enableFormFields();
    });
  });

  describe("keyboard submit", () => {
    let form: HTMLFormElement;
    let submit: jest.Mock;

    const keydown = (
      target: HTMLElement,
      init: KeyboardEventInit,
    ): { defaultPrevented: boolean } => {
      const event = new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
        ...init,
      });
      target.dispatchEvent(event);
      return event;
    };

    beforeEach(() => {
      form = fixture.debugElement.query(By.css("form")).nativeElement;

      // Replace the submit handler so the test only asserts that the submit path was triggered.
      submit = jest.fn().mockResolvedValue(undefined);
      component.submit = submit;
      fixture.detectChanges();
    });

    it("submits the form on Ctrl+Enter", () => {
      const event = keydown(form, { ctrlKey: true });

      expect(submit).toHaveBeenCalledTimes(1);
      expect(event.defaultPrevented).toBe(true);
    });

    it("submits the form on Meta+Enter", () => {
      const event = keydown(form, { metaKey: true });

      expect(submit).toHaveBeenCalledTimes(1);
      expect(event.defaultPrevented).toBe(true);
    });

    it("submits the form on Ctrl+Enter from a textarea inside the form", () => {
      const textarea = form.appendChild(document.createElement("textarea"));

      keydown(textarea, { ctrlKey: true });

      expect(submit).toHaveBeenCalledTimes(1);
    });

    it("does not submit the form on plain Enter in a textarea", () => {
      const textarea = form.appendChild(document.createElement("textarea"));

      const event = keydown(textarea, {});

      expect(submit).not.toHaveBeenCalled();
      expect(event.defaultPrevented).toBe(false);
    });

    it("ignores the shortcut during IME composition", () => {
      const event = keydown(form, { ctrlKey: true, isComposing: true });

      expect(submit).not.toHaveBeenCalled();
      expect(event.defaultPrevented).toBe(false);
    });

    it("does not submit the form when Ctrl and Meta are both held", () => {
      const event = keydown(form, { ctrlKey: true, metaKey: true });

      expect(submit).not.toHaveBeenCalled();
      expect(event.defaultPrevented).toBe(false);
    });

    it("ignores auto-repeated key presses", () => {
      keydown(form, { ctrlKey: true, repeat: true });

      expect(submit).not.toHaveBeenCalled();
    });

    it("does not submit again while a submit is still running", () => {
      submit.mockReturnValue(new Promise<void>(() => {}));

      keydown(form, { ctrlKey: true });
      keydown(form, { metaKey: true });

      expect(submit).toHaveBeenCalledTimes(1);
    });
  });
});
