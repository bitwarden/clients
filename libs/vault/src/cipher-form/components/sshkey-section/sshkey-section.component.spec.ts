import { NO_ERRORS_SCHEMA } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { mock } from "jest-mock-extended";
import { BehaviorSubject, Subject } from "rxjs";

import { ClientType } from "@bitwarden/common/enums";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { SdkService } from "@bitwarden/common/platform/abstractions/sdk/sdk.service";
import { SshKeyView } from "@bitwarden/common/vault/models/view/ssh-key.view";
import { ToastService } from "@bitwarden/components";
import { generate_ssh_key } from "@bitwarden/sdk-internal";

import { SshImportPromptService } from "../../../services/ssh-import-prompt.service";
import { FILE_PICKER_POPOUT } from "../../abstractions/file-picker-popout";
import { CipherFormContainer } from "../../cipher-form-container";

import { SshKeySectionComponent } from "./sshkey-section.component";

jest.mock("@bitwarden/sdk-internal", () => {
  return {
    ...jest.requireActual("@bitwarden/sdk-internal"),
    generate_ssh_key: jest.fn(),
  };
});

describe("SshKeySectionComponent", () => {
  let fixture: ComponentFixture<SshKeySectionComponent>;
  let component: SshKeySectionComponent;
  const mockI18nService = mock<I18nService>();

  let formStatusChange$: Subject<string>;

  let cipherFormContainer: {
    registerChildForm: jest.Mock;
    patchCipher: jest.Mock;
    getInitialCipherView: jest.Mock;
    formStatusChange$: Subject<string>;
  };

  let sdkClient$: BehaviorSubject<unknown>;
  let sdkService: { client$: BehaviorSubject<unknown> };

  let sshImportPromptService: { importSshKeyFromClipboard: jest.Mock; importSshKey: jest.Mock };

  let platformUtilsService: { getClientType: jest.Mock };

  let postQuantumFlag$: BehaviorSubject<boolean>;

  let ecdsaFlag$: BehaviorSubject<boolean>;

  let toastService: { showToast: jest.Mock };

  let filePickerPopout: { ensureFilePickerAvailable: jest.Mock };

  const query = (testId: string) => fixture.debugElement.query(By.css(`[data-testid="${testId}"]`));

  const expectImportErrorInCard = (message: string) => {
    const error = query("import-error");
    expect(error).not.toBeNull();
    expect(error.nativeElement.getAttribute("role")).toBe("alert");
    expect(error.nativeElement.textContent).toContain(message);
    expect(query("import-dropzone").nativeElement.contains(error.nativeElement)).toBe(true);
    expect(query("import-dropzone").nativeElement.classList).toContain("tw-border-border-danger");
    expect(query("choose-file")).not.toBeNull();
    expect(query("import-privateKey")).not.toBeNull();
  };

  const expectImportFailureCallout = (message: string) => {
    const callout = query("import-failure");
    expect(callout).not.toBeNull();
    expect(callout.nativeElement.getAttribute("role")).toBe("alert");
    expect(callout.nativeElement.textContent).toContain("sshKeyImportFailedTitle");
    expect(callout.nativeElement.textContent).toContain(message);
    expect(query("import-error")).toBeNull();
    expect(query("choose-file")).not.toBeNull();
    expect(query("import-privateKey")).not.toBeNull();
  };

  beforeEach(async () => {
    formStatusChange$ = new Subject<string>();

    cipherFormContainer = {
      registerChildForm: jest.fn(),
      patchCipher: jest.fn(),
      getInitialCipherView: jest.fn(),
      formStatusChange$,
    };

    sdkClient$ = new BehaviorSubject<unknown>({});
    sdkService = { client$: sdkClient$ };

    sshImportPromptService = {
      importSshKeyFromClipboard: jest.fn(),
      importSshKey: jest.fn(),
    };

    platformUtilsService = {
      getClientType: jest.fn(),
    };

    toastService = { showToast: jest.fn() };

    filePickerPopout = { ensureFilePickerAvailable: jest.fn().mockResolvedValue(true) };

    postQuantumFlag$ = new BehaviorSubject<boolean>(false);
    ecdsaFlag$ = new BehaviorSubject<boolean>(false);
    const configService = mock<ConfigService>();
    configService.getFeatureFlag$.mockImplementation((flag) => {
      if (flag === FeatureFlag.PostQuantumSshKeys) {
        return postQuantumFlag$;
      }
      return flag === FeatureFlag.SSHecdsa ? ecdsaFlag$ : new BehaviorSubject(false);
    });

    await TestBed.configureTestingModule({
      imports: [SshKeySectionComponent],
      providers: [
        { provide: I18nService, useValue: mockI18nService },
        { provide: CipherFormContainer, useValue: cipherFormContainer },
        { provide: SdkService, useValue: sdkService },
        { provide: SshImportPromptService, useValue: sshImportPromptService },
        { provide: PlatformUtilsService, useValue: platformUtilsService },
        { provide: ConfigService, useValue: configService },
        { provide: ToastService, useValue: toastService },
        { provide: FILE_PICKER_POPOUT, useValue: filePickerPopout },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();

    mockI18nService.t.mockImplementation((key) => key);

    fixture = TestBed.createComponent(SshKeySectionComponent);
    component = fixture.componentInstance;

    // minimal required inputs
    fixture.componentRef.setInput("originalCipherView", { edit: true, sshKey: null });

    (generate_ssh_key as unknown as jest.Mock).mockReset();
  });

  it("registers the sshKeyDetails form with the container in the constructor", () => {
    expect(cipherFormContainer.registerChildForm).toHaveBeenCalledTimes(1);
    expect(cipherFormContainer.registerChildForm).toHaveBeenCalledWith(
      "sshKeyDetails",
      component.sshKeyForm,
    );
  });

  it("patches cipher sshKey whenever the form changes", () => {
    component.sshKeyForm.patchValue({
      privateKey: "priv",
      publicKey: "pub",
      keyFingerprint: "fp",
    });

    expect(cipherFormContainer.patchCipher).toHaveBeenCalledTimes(1);
    const patchFn = cipherFormContainer.patchCipher.mock.calls[0][0] as (c: any) => any;

    const cipher: any = {};
    const patched = patchFn(cipher);

    expect(patched.sshKey).toBeInstanceOf(SshKeyView);
    expect(patched.sshKey.privateKey).toBe("priv");
    expect(patched.sshKey.publicKey).toBe("pub");
    expect(patched.sshKey.keyFingerprint).toBe("fp");
  });

  it("ngOnInit uses initial cipher sshKey (prefill) when present and does not generate", async () => {
    cipherFormContainer.getInitialCipherView.mockReturnValue({
      sshKey: { privateKey: "p1", publicKey: "p2", keyFingerprint: "p3" },
    });

    platformUtilsService.getClientType.mockReturnValue(ClientType.Desktop);

    await component.ngOnInit();

    expect(generate_ssh_key).not.toHaveBeenCalled();
    expect(component.sshKeyForm.get("privateKey")?.value).toBe("p1");
    expect(component.sshKeyForm.get("publicKey")?.value).toBe("p2");
    expect(component.sshKeyForm.get("keyFingerprint")?.value).toBe("p3");
  });

  it.each(["generate", "import"] as const)(
    "ngOnInit treats an empty prefill sshKey as a new key in %s mode",
    async (mode) => {
      cipherFormContainer.getInitialCipherView.mockReturnValue({
        name: "cached",
        sshKey: new SshKeyView(),
      });
      (generate_ssh_key as unknown as jest.Mock).mockReturnValue({
        privateKey: "genPriv",
        publicKey: "genPub",
        fingerprint: "genFp",
      });
      platformUtilsService.getClientType.mockReturnValue(ClientType.Desktop);
      component.sshKeyForm.controls.keyMode.setValue(mode);

      await component.ngOnInit();
      fixture.detectChanges();

      expect(component.isNewKey()).toBe(true);
      expect(query("key-mode")).not.toBeNull();
      expect(generate_ssh_key).toHaveBeenCalledTimes(mode === "generate" ? 1 : 0);
      expect(component.sshKeyForm.value.privateKey).toBe(mode === "generate" ? "genPriv" : "");
    },
  );

  it("ngOnInit falls back to originalCipherView sshKey when prefill is missing", async () => {
    cipherFormContainer.getInitialCipherView.mockReturnValue(null);
    fixture.componentRef.setInput("originalCipherView", {
      edit: true,
      sshKey: { privateKey: "o1", publicKey: "o2", keyFingerprint: "o3" },
    });

    platformUtilsService.getClientType.mockReturnValue(ClientType.Desktop);

    await component.ngOnInit();

    expect(generate_ssh_key).not.toHaveBeenCalled();
    expect(component.sshKeyForm.get("privateKey")?.value).toBe("o1");
    expect(component.sshKeyForm.get("publicKey")?.value).toBe("o2");
    expect(component.sshKeyForm.get("keyFingerprint")?.value).toBe("o3");
  });

  it("ngOnInit generates an ssh key when no sshKey exists and populates the form", async () => {
    cipherFormContainer.getInitialCipherView.mockReturnValue(null);
    fixture.componentRef.setInput("originalCipherView", { edit: true, sshKey: null });

    (generate_ssh_key as unknown as jest.Mock).mockReturnValue({
      privateKey: "genPriv",
      publicKey: "genPub",
      fingerprint: "genFp",
    });

    platformUtilsService.getClientType.mockReturnValue(ClientType.Desktop);

    await component.ngOnInit();

    expect(generate_ssh_key).toHaveBeenCalledTimes(1);
    expect(generate_ssh_key).toHaveBeenCalledWith("Ed25519");
    expect(component.sshKeyForm.get("privateKey")?.value).toBe("genPriv");
    expect(component.sshKeyForm.get("publicKey")?.value).toBe("genPub");
    expect(component.sshKeyForm.get("keyFingerprint")?.value).toBe("genFp");
  });

  it("sets showImport true when not Web and originalCipherView.edit is true", async () => {
    cipherFormContainer.getInitialCipherView.mockReturnValue({
      sshKey: { privateKey: "p1", publicKey: "p2", keyFingerprint: "p3" },
    });

    platformUtilsService.getClientType.mockReturnValue(ClientType.Desktop);
    fixture.componentRef.setInput("originalCipherView", { edit: true, sshKey: null } as any);

    await component.ngOnInit();

    expect(component.showImport()).toBe(true);
  });

  it("keeps showImport false when client type is Web", async () => {
    cipherFormContainer.getInitialCipherView.mockReturnValue({
      sshKey: { privateKey: "p1", publicKey: "p2", keyFingerprint: "p3" },
    });

    platformUtilsService.getClientType.mockReturnValue(ClientType.Web);
    fixture.componentRef.setInput("originalCipherView", { edit: true, sshKey: null } as any);

    await component.ngOnInit();

    expect(component.showImport()).toBe(false);
  });

  it("renders the clipboard import button in import mode only when showImport is true", async () => {
    cipherFormContainer.getInitialCipherView.mockReturnValue(null);
    (generate_ssh_key as unknown as jest.Mock).mockReturnValue({
      privateKey: "p",
      publicKey: "q",
      fingerprint: "f",
    });
    platformUtilsService.getClientType.mockReturnValue(ClientType.Desktop);

    await component.ngOnInit();
    await component.setKeyMode("import");
    fixture.detectChanges();

    expect(fixture.debugElement.query(By.css('[data-testid="import-privateKey"]'))).not.toBeNull();
  });

  it("importSshKeyFromClipboard sets form values when a key is returned", async () => {
    sshImportPromptService.importSshKeyFromClipboard.mockResolvedValue({
      privateKey: "cPriv",
      publicKey: "cPub",
      keyFingerprint: "cFp",
    });

    await component.importSshKeyFromClipboard();

    expect(component.sshKeyForm.get("privateKey")?.value).toBe("cPriv");
    expect(component.sshKeyForm.get("publicKey")?.value).toBe("cPub");
    expect(component.sshKeyForm.get("keyFingerprint")?.value).toBe("cFp");
  });

  it("importSshKeyFromClipboard clears the key fields when null is returned", async () => {
    component.sshKeyForm.patchValue({ privateKey: "a", publicKey: "b", keyFingerprint: "c" });
    sshImportPromptService.importSshKeyFromClipboard.mockResolvedValue(null);

    await component.importSshKeyFromClipboard();

    expect(component.sshKeyForm.get("privateKey")?.value).toBe("");
    expect(component.sshKeyForm.get("publicKey")?.value).toBe("");
    expect(component.sshKeyForm.get("keyFingerprint")?.value).toBe("");
  });

  describe("key type select", () => {
    const mockGenerated = () =>
      (generate_ssh_key as unknown as jest.Mock).mockReturnValue({
        privateKey: "genPriv",
        publicKey: "genPub",
        fingerprint: "genFp",
      });

    it("renders for a new key and defaults to Ed25519", async () => {
      mockGenerated();
      cipherFormContainer.getInitialCipherView.mockReturnValue(null);
      platformUtilsService.getClientType.mockReturnValue(ClientType.Desktop);

      await component.ngOnInit();
      fixture.detectChanges();

      expect(fixture.debugElement.query(By.css('[data-testid="key-algorithm"]'))).not.toBeNull();
      expect(component.sshKeyForm.controls.keyAlgorithm.value).toBe("Ed25519");
    });

    it("regenerates the key when the select changes", async () => {
      mockGenerated();
      cipherFormContainer.getInitialCipherView.mockReturnValue(null);
      platformUtilsService.getClientType.mockReturnValue(ClientType.Desktop);
      await component.ngOnInit();
      (generate_ssh_key as unknown as jest.Mock).mockClear();
      (generate_ssh_key as unknown as jest.Mock).mockReturnValue({
        privateKey: "rsaPriv",
        publicKey: "rsaPub",
        fingerprint: "rsaFp",
      });

      component.sshKeyForm.controls.keyAlgorithm.setValue("Rsa4096");
      await fixture.whenStable();

      expect(generate_ssh_key).toHaveBeenCalledWith("Rsa4096");
      expect(component.sshKeyForm.value.privateKey).toBe("rsaPriv");
    });

    it("generates a key with the selected algorithm when the regenerate button is clicked", async () => {
      mockGenerated();
      cipherFormContainer.getInitialCipherView.mockReturnValue(null);
      platformUtilsService.getClientType.mockReturnValue(ClientType.Desktop);
      await component.ngOnInit();
      fixture.detectChanges();
      (generate_ssh_key as unknown as jest.Mock).mockReturnValue({
        privateKey: "rsaPriv",
        publicKey: "rsaPub",
        fingerprint: "rsaFp",
      });
      component.sshKeyForm.controls.keyAlgorithm.setValue("Rsa4096");

      fixture.debugElement.query(By.css('[data-testid="generate-key"]')).nativeElement.click();
      await fixture.whenStable();

      expect(generate_ssh_key).toHaveBeenCalledWith("Rsa4096");
      expect(component.sshKeyForm.value.privateKey).toBe("rsaPriv");
      expect(component.sshKeyForm.value.publicKey).toBe("rsaPub");
      expect(component.sshKeyForm.value.keyFingerprint).toBe("rsaFp");
      expect(component.statusMessage()).not.toBe("");
    });

    it("does not write the algorithm to the cipher sshKey", async () => {
      component.sshKeyForm.patchValue({ keyAlgorithm: "Rsa3072" });
      const patchFn = cipherFormContainer.patchCipher.mock.calls.at(-1)[0] as (c: any) => any;
      expect(patchFn({}).sshKey).not.toHaveProperty("keyAlgorithm");
    });

    it("is hidden and does not regenerate when editing an existing key", async () => {
      cipherFormContainer.getInitialCipherView.mockReturnValue(null);
      fixture.componentRef.setInput("originalCipherView", {
        edit: true,
        sshKey: { privateKey: "o1", publicKey: "o2", keyFingerprint: "o3" },
      });
      platformUtilsService.getClientType.mockReturnValue(ClientType.Desktop);

      await component.ngOnInit();
      fixture.detectChanges();
      component.sshKeyForm.controls.keyAlgorithm.setValue("Rsa4096");
      await Promise.resolve();

      expect(fixture.debugElement.query(By.css('[data-testid="key-algorithm"]'))).toBeNull();
      expect(generate_ssh_key).not.toHaveBeenCalled();
    });

    it("sets keyMode out of the cipher sshKey", () => {
      component.sshKeyForm.patchValue({ keyMode: "import" });
      const patchFn = cipherFormContainer.patchCipher.mock.calls.at(-1)[0] as (c: any) => any;
      expect(patchFn({}).sshKey).not.toHaveProperty("keyMode");
    });

    it("shows no separate message for a generated key of any size", async () => {
      (generate_ssh_key as unknown as jest.Mock).mockReturnValue({
        privateKey: "a".repeat(3900),
        publicKey: "pub",
        fingerprint: "fp",
      });
      postQuantumFlag$.next(true);
      component.sshKeyForm.controls.keyAlgorithm.setValue("MlDsa44Ed25519", { emitEvent: false });
      await component.onGenerateClicked();
      fixture.detectChanges();

      expect(fixture.debugElement.query(By.css('[data-testid="key-too-large-error"]'))).toBeNull();
      expect(fixture.nativeElement.textContent).not.toContain("sshKeyTooLarge");
    });

    it("lists the algorithms in display order with ECDSA only when the SSHecdsa flag is on", () => {
      expect(component.keyAlgorithmOptions().map((o) => o.value)).toEqual([
        "Ed25519",
        "Rsa3072",
        "Rsa4096",
      ]);

      ecdsaFlag$.next(true);
      postQuantumFlag$.next(true);

      expect(component.keyAlgorithmOptions().map((o) => o.value)).toEqual([
        "Ed25519",
        "Rsa3072",
        "Rsa4096",
        "EcdsaP256",
        "EcdsaP384",
        "EcdsaP521",
        "MlDsa44Ed25519",
      ]);
    });

    it("resets the algorithm to the default when the selected option is no longer offered", async () => {
      mockGenerated();
      cipherFormContainer.getInitialCipherView.mockReturnValue(null);
      platformUtilsService.getClientType.mockReturnValue(ClientType.Desktop);
      postQuantumFlag$.next(true);
      ecdsaFlag$.next(true);
      await component.ngOnInit();
      fixture.detectChanges();

      component.sshKeyForm.controls.keyAlgorithm.setValue("MlDsa44Ed25519");
      postQuantumFlag$.next(false);
      fixture.detectChanges();
      expect(component.sshKeyForm.controls.keyAlgorithm.value).toBe("Ed25519");

      component.sshKeyForm.controls.keyAlgorithm.setValue("EcdsaP256");
      ecdsaFlag$.next(false);
      fixture.detectChanges();
      expect(component.sshKeyForm.controls.keyAlgorithm.value).toBe("Ed25519");
    });

    it("shows an error toast and does not announce generation when generating fails", async () => {
      mockGenerated();
      cipherFormContainer.getInitialCipherView.mockReturnValue(null);
      platformUtilsService.getClientType.mockReturnValue(ClientType.Desktop);
      await component.ngOnInit();
      (generate_ssh_key as unknown as jest.Mock).mockImplementation(() => {
        throw new Error("boom");
      });

      await component.onGenerateClicked();

      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "error", message: "unexpectedError" }),
      );
      expect(component.statusMessage()).toBe("");
    });

    it("offers the post-quantum option only when the feature flag is on", () => {
      expect(component.keyAlgorithmOptions().map((o) => o.value)).not.toContain("MlDsa44Ed25519");

      postQuantumFlag$.next(true);

      expect(component.keyAlgorithmOptions().map((o) => o.value)).toContain("MlDsa44Ed25519");
      expect(component.keyAlgorithmOptions().map((o) => o.value)).toContain("Ed25519");
    });
  });

  describe("key mode", () => {
    beforeEach(async () => {
      (generate_ssh_key as unknown as jest.Mock).mockReturnValue({
        privateKey: "genPriv",
        publicKey: "genPub",
        fingerprint: "genFp",
      });
      cipherFormContainer.getInitialCipherView.mockReturnValue(null);
      platformUtilsService.getClientType.mockReturnValue(ClientType.Web);
      await component.ngOnInit();
      fixture.detectChanges();
    });

    it("renders the mode toggle and defaults to generate", () => {
      expect(fixture.debugElement.query(By.css('[data-testid="key-mode"]'))).not.toBeNull();
      expect(component.sshKeyForm.controls.keyMode.value).toBe("generate");
      expect(fixture.debugElement.query(By.css('[data-testid="generate-key"]'))).not.toBeNull();
      expect(fixture.debugElement.query(By.css('[data-testid="import-text"]'))).toBeNull();
    });

    it("shows the file and clipboard buttons with the key fields hidden in import mode", async () => {
      await component.setKeyMode("import");
      fixture.detectChanges();

      expect(fixture.debugElement.query(By.css('[data-testid="choose-file"]'))).not.toBeNull();
      expect(
        fixture.debugElement.query(By.css('[data-testid="import-privateKey"]')),
      ).not.toBeNull();
      expect(fixture.debugElement.query(By.css('[data-testid="import-text"]'))).toBeNull();
      expect(fixture.debugElement.query(By.css('[data-testid="key-algorithm"]'))).toBeNull();
      expect(fixture.debugElement.query(By.css("#privateKey"))).toBeNull();
      expect(fixture.debugElement.query(By.css("#publicKey"))).toBeNull();
      expect(fixture.debugElement.query(By.css("#keyFingerprint"))).toBeNull();
      expect(component.sshKeyForm.controls.privateKey.invalid).toBe(true);
      expect(component.sshKeyForm.invalid).toBe(true);
      expect(component.keyImported()).toBe(false);
    });

    describe("choose file", () => {
      let pickerClick: jest.SpyInstance;

      beforeEach(async () => {
        await component.setKeyMode("import");
        fixture.detectChanges();
        pickerClick = jest.spyOn(HTMLInputElement.prototype, "click").mockImplementation();
      });

      afterEach(() => pickerClick.mockRestore());

      const chooseFile = async () => {
        fixture.debugElement.query(By.css('[data-testid="choose-file"]')).nativeElement.click();
        await fixture.whenStable();
      };

      it("opens the file picker when it is available in this window", async () => {
        await chooseFile();

        expect(filePickerPopout.ensureFilePickerAvailable).toHaveBeenCalledTimes(1);
        expect(pickerClick).toHaveBeenCalledTimes(1);
      });

      it("does not open the file picker when the client popped out to pick the file", async () => {
        filePickerPopout.ensureFilePickerAvailable.mockResolvedValue(false);

        await chooseFile();

        expect(filePickerPopout.ensureFilePickerAvailable).toHaveBeenCalledTimes(1);
        expect(pickerClick).not.toHaveBeenCalled();
      });
    });

    it("imports a chosen file and patches the form", async () => {
      sshImportPromptService.importSshKey.mockResolvedValue({
        privateKey: "iPriv",
        publicKey: "iPub",
        keyFingerprint: "iFp",
      });
      await component.setKeyMode("import");
      const file = { text: () => Promise.resolve("KEY") };
      const target = { files: [file], value: "x" };

      await component.onFileSelected({ target } as any);
      fixture.detectChanges();

      expect(sshImportPromptService.importSshKey).toHaveBeenCalledWith("KEY", expect.any(Function));
      expect(target.value).toBe("");
      expect(component.sshKeyForm.value.privateKey).toBe("iPriv");
      expect(component.sshKeyForm.value.publicKey).toBe("iPub");
      expect(component.sshKeyForm.value.keyFingerprint).toBe("iFp");
      expect(component.keyImported()).toBe(true);
      expect(component.sshKeyForm.valid).toBe(true);
      expect(fixture.debugElement.query(By.css("#privateKey"))).not.toBeNull();
      expect(fixture.debugElement.query(By.css("#publicKey"))).not.toBeNull();
      expect(fixture.debugElement.query(By.css("#keyFingerprint"))).not.toBeNull();
      expect(component.statusMessage()).toBe("sshKeyImportedTitle");
    });

    describe("clipboard import on Web", () => {
      const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
      let readText: jest.Mock;

      beforeEach(() => {
        readText = jest.fn();
        Object.defineProperty(navigator, "clipboard", {
          value: { readText },
          configurable: true,
        });
      });

      afterEach(() => {
        if (originalClipboard) {
          Object.defineProperty(navigator, "clipboard", originalClipboard);
        } else {
          delete (navigator as any).clipboard;
        }
      });

      it("reads the browser clipboard and imports the text", async () => {
        readText.mockResolvedValue("CLIP");
        sshImportPromptService.importSshKey.mockResolvedValue({
          privateKey: "cPriv",
          publicKey: "cPub",
          keyFingerprint: "cFp",
        });
        await component.setKeyMode("import");

        await component.importSshKeyFromClipboard();

        expect(readText).toHaveBeenCalledTimes(1);
        expect(sshImportPromptService.importSshKey).toHaveBeenCalledWith(
          "CLIP",
          expect.any(Function),
        );
        expect(sshImportPromptService.importSshKeyFromClipboard).not.toHaveBeenCalled();
        expect(component.sshKeyForm.value.privateKey).toBe("cPriv");
        expect(component.keyImported()).toBe(true);
      });

      it("shows a toast when reading the clipboard is rejected", async () => {
        readText.mockRejectedValue(new Error("denied"));
        await component.setKeyMode("import");

        await component.importSshKeyFromClipboard();
        fixture.detectChanges();

        expect(sshImportPromptService.importSshKey).not.toHaveBeenCalled();
        expect(component.keyImported()).toBe(false);
        expect(component.sshKeyForm.value.privateKey).toBe("");
        expect(toastService.showToast).toHaveBeenCalledWith(
          expect.objectContaining({ variant: "error", message: "sshKeyClipboardUnavailable" }),
        );
        expectImportErrorInCard("sshKeyClipboardUnavailable");
      });

      it("shows a toast when the clipboard is empty", async () => {
        readText.mockResolvedValue("  ");
        await component.setKeyMode("import");

        await component.importSshKeyFromClipboard();
        fixture.detectChanges();

        expect(sshImportPromptService.importSshKey).not.toHaveBeenCalled();
        expect(toastService.showToast).toHaveBeenCalledWith(
          expect.objectContaining({ message: "sshKeyClipboardUnavailable" }),
        );
        expectImportErrorInCard("sshKeyClipboardUnavailable");
      });
    });

    it("keeps the key fields hidden and the form invalid when the import fails", async () => {
      sshImportPromptService.importSshKey.mockResolvedValue(null);
      await component.setKeyMode("import");
      const file = { text: () => Promise.resolve("bad") };

      await component.onFileSelected({ target: { files: [file], value: "" } } as any);
      fixture.detectChanges();

      expect(sshImportPromptService.importSshKey).toHaveBeenCalledWith("bad", expect.any(Function));
      expect(component.keyImported()).toBe(false);
      expect(component.sshKeyForm.value.privateKey).toBe("");
      expect(component.sshKeyForm.invalid).toBe(true);
      expect(fixture.debugElement.query(By.css("#privateKey"))).toBeNull();
    });

    it("clears a previously imported key when a later import fails", async () => {
      sshImportPromptService.importSshKey
        .mockResolvedValueOnce({ privateKey: "iPriv", publicKey: "iPub", keyFingerprint: "iFp" })
        .mockResolvedValueOnce(null);
      await component.setKeyMode("import");
      const file = { text: () => Promise.resolve("KEY") };

      await component.onFileSelected({ target: { files: [file], value: "" } } as any);
      expect(component.keyImported()).toBe(true);

      await component.onFileSelected({ target: { files: [file], value: "" } } as any);

      expect(component.keyImported()).toBe(false);
      expect(component.statusMessage()).toBe("");
      expect(component.sshKeyForm.value.privateKey).toBe("");
      expect(component.sshKeyForm.value.publicKey).toBe("");
      expect(component.sshKeyForm.value.keyFingerprint).toBe("");
      expect(component.sshKeyForm.invalid).toBe(true);
    });

    it("marks an oversized imported key invalid, blocks Save and shows the message once", async () => {
      sshImportPromptService.importSshKey.mockResolvedValue({
        privateKey: "a".repeat(3900),
        publicKey: "iPub",
        keyFingerprint: "iFp",
      });
      await component.setKeyMode("import");
      const file = { text: () => Promise.resolve("KEY") };

      await component.onFileSelected({ target: { files: [file], value: "" } } as any);
      fixture.detectChanges();

      const privateKey = component.sshKeyForm.controls.privateKey;
      expect(component.sshKeyForm.invalid).toBe(true);
      expect(privateKey.errors?.privateKeyTooLarge).toEqual({ message: "sshKeyTooLarge" });
      expect(privateKey.touched).toBe(true);
      expect(component.statusMessage()).toBe("");
      expect(component.showImportRequiredError()).toBe(false);
      expect(query("import-error")).toBeNull();
      expect(query("import-success")).toBeNull();
      expect(fixture.debugElement.query(By.css('[data-testid="key-too-large-error"]'))).toBeNull();
    });

    describe("result card", () => {
      const ED25519_KEY = {
        privateKey: "iPriv",
        publicKey: "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIA comment",
        keyFingerprint: "SHA256:abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG",
      };
      const file = { text: () => Promise.resolve("KEY") };
      const importFile = async () => {
        await component.onFileSelected({ target: { files: [file], value: "" } } as any);
        fixture.detectChanges();
      };

      beforeEach(async () => {
        await component.setKeyMode("import");
        fixture.detectChanges();
      });

      it("replaces the drop zone with a success card that shows the key type and fingerprint", async () => {
        sshImportPromptService.importSshKey.mockResolvedValue(ED25519_KEY);

        await importFile();

        const card = query("import-success");
        expect(card).not.toBeNull();
        expect(card.nativeElement.textContent).toContain("sshKeyImportedTitle");
        expect(query("import-summary").nativeElement.textContent.trim()).toBe(
          "sshKeyImportedTypeEd25519 · SHA256:abcdefghijkl…",
        );
        expect(query("import-dropzone")).toBeNull();
        expect(query("choose-file")).toBeNull();
        expect(query("import-privateKey")).toBeNull();
        expect(query("key-status").nativeElement.textContent.trim()).toBe("sshKeyImportedTitle");
        expect(fixture.debugElement.query(By.css("#privateKey"))).not.toBeNull();
        expect(fixture.debugElement.query(By.css("#publicKey"))).not.toBeNull();
        expect(fixture.debugElement.query(By.css("#keyFingerprint"))).not.toBeNull();
      });

      it.each([
        ["ecdsa-sha2-nistp256 AAAA", "sshKeyTypeEcdsaP256"],
        ["ecdsa-sha2-nistp384 AAAA", "sshKeyTypeEcdsaP384"],
        ["ecdsa-sha2-nistp521 AAAA", "sshKeyTypeEcdsaP521"],
        ["ssh-mldsa44-ed25519 AAAA", "sshKeyTypeMlDsa44Ed25519"],
      ])("labels a %s public key with the %s key type label", async (publicKey, label) => {
        sshImportPromptService.importSshKey.mockResolvedValue({
          ...ED25519_KEY,
          publicKey,
          keyFingerprint: "SHA256:short",
        });

        await importFile();

        expect(query("import-summary").nativeElement.textContent.trim()).toBe(
          `${label} · SHA256:short`,
        );
      });

      it("labels an RSA public key with its modulus size", async () => {
        const field = (bytes: number[]) => [0, 0, bytes.length >> 8, bytes.length & 0xff, ...bytes];
        const modulus = [0, 0x80, ...new Array(383).fill(1)];
        const blob = [
          ...field([...Buffer.from("ssh-rsa")]),
          ...field([1, 0, 1]),
          ...field(modulus),
        ];
        sshImportPromptService.importSshKey.mockResolvedValue({
          ...ED25519_KEY,
          publicKey: `ssh-rsa ${Buffer.from(blob).toString("base64")}`,
          keyFingerprint: "SHA256:short",
        });

        await importFile();

        expect(mockI18nService.t).toHaveBeenCalledWith("sshKeyImportedTypeRsa", "3072");
        expect(query("import-summary").nativeElement.textContent.trim()).toBe(
          "sshKeyImportedTypeRsa · SHA256:short",
        );
      });

      it("shows only the fingerprint when the key type is unknown", async () => {
        sshImportPromptService.importSshKey.mockResolvedValue({
          ...ED25519_KEY,
          publicKey: "ssh-unknown AAAA",
          keyFingerprint: "SHA256:short",
        });

        await importFile();

        expect(query("import-summary").nativeElement.textContent.trim()).toBe("SHA256:short");
      });

      it("returns to the empty drop zone and clears the key when Replace key is selected", async () => {
        sshImportPromptService.importSshKey.mockResolvedValue(ED25519_KEY);
        await importFile();

        query("replace-key").nativeElement.click();
        fixture.detectChanges();

        expect(query("import-success")).toBeNull();
        expect(query("import-dropzone")).not.toBeNull();
        expect(query("choose-file")).not.toBeNull();
        expect(query("import-privateKey")).not.toBeNull();
        expect(query("import-error")).toBeNull();
        expect(component.keyImported()).toBe(false);
        expect(component.sshKeyForm.value.privateKey).toBe("");
        expect(component.sshKeyForm.value.publicKey).toBe("");
        expect(component.sshKeyForm.value.keyFingerprint).toBe("");
        expect(fixture.debugElement.query(By.css("#privateKey"))).toBeNull();
      });

      it("does not show the import required error after Replace key", async () => {
        sshImportPromptService.importSshKey.mockResolvedValue(ED25519_KEY);
        component.sshKeyForm.markAllAsTouched();
        await importFile();

        query("replace-key").nativeElement.click();
        fixture.detectChanges();

        expect(query("import-error")).toBeNull();
      });
    });

    describe("import errors", () => {
      const file = { text: () => Promise.resolve("KEY") };
      const importFile = async () => {
        await component.onFileSelected({ target: { files: [file], value: "" } } as any);
        fixture.detectChanges();
      };
      const failWith =
        (message: string) =>
        async (_text: string, onFailure: (m: string) => void): Promise<null> => {
          onFailure(message);
          return null;
        };

      beforeEach(async () => {
        await component.setKeyMode("import");
        fixture.detectChanges();
      });

      it.each(["invalidSshKey", "sshKeyTypeUnsupported"])(
        "shows %s in an error callout without a toast and keeps both import buttons",
        async (message) => {
          sshImportPromptService.importSshKey.mockImplementation(failWith(message));

          await importFile();

          expectImportFailureCallout(message);
          expect(query("reenter-password")).toBeNull();
          expect(query("import-success")).toBeNull();
          expect(component.keyImported()).toBe(false);
          expect(toastService.showToast).not.toHaveBeenCalled();
        },
      );

      it("offers to re-enter the password after a wrong password and imports the key on retry", async () => {
        sshImportPromptService.importSshKey.mockImplementationOnce(
          async (_text: string, onFailure: (m: string, reason?: string) => void) => {
            onFailure("sshKeyWrongPassword", "wrongPassword");
            return null;
          },
        );
        await importFile();
        expectImportFailureCallout("sshKeyWrongPassword");
        expect(toastService.showToast).not.toHaveBeenCalled();
        sshImportPromptService.importSshKey.mockResolvedValueOnce({
          privateKey: "iPriv",
          publicKey: "ssh-ed25519 AAAA",
          keyFingerprint: "SHA256:short",
        });

        query("reenter-password").nativeElement.click();
        await fixture.whenStable();
        fixture.detectChanges();

        expect(sshImportPromptService.importSshKey).toHaveBeenLastCalledWith(
          "KEY",
          expect.any(Function),
        );
        expect(query("import-failure")).toBeNull();
        expect(query("import-success")).not.toBeNull();
      });

      it("shows a clipboard import failure from the service in the drop zone", async () => {
        platformUtilsService.getClientType.mockReturnValue(ClientType.Desktop);
        sshImportPromptService.importSshKeyFromClipboard.mockImplementation(
          async (onFailure: (m: string) => void) => {
            onFailure("invalidSshKey");
            return null;
          },
        );

        await component.importSshKeyFromClipboard();
        fixture.detectChanges();

        expectImportFailureCallout("invalidSshKey");
      });

      it("does not show an error when the import is cancelled", async () => {
        sshImportPromptService.importSshKey.mockResolvedValue(null);

        await importFile();

        expect(query("import-error")).toBeNull();
        expect(query("import-dropzone")).not.toBeNull();
      });

      it("clears the error on the next successful import", async () => {
        sshImportPromptService.importSshKey.mockImplementationOnce(failWith("invalidSshKey"));
        sshImportPromptService.importSshKey.mockResolvedValueOnce({
          privateKey: "iPriv",
          publicKey: "ssh-ed25519 AAAA",
          keyFingerprint: "SHA256:short",
        });
        await importFile();
        expectImportFailureCallout("invalidSshKey");

        await importFile();

        expect(query("import-failure")).toBeNull();
        expect(query("import-success")).not.toBeNull();
      });

      it("clears the error when the next import starts", async () => {
        sshImportPromptService.importSshKey.mockImplementationOnce(failWith("invalidSshKey"));
        await importFile();
        let finishImport: (key: null) => void = () => undefined;
        sshImportPromptService.importSshKey.mockReturnValueOnce(
          new Promise((resolve) => (finishImport = resolve)),
        );

        const pending = importFile();
        fixture.detectChanges();
        expect(query("import-failure")).toBeNull();
        finishImport(null);
        await pending;
      });

      it("clears a stale import error when choosing a file again and when switching mode", async () => {
        sshImportPromptService.importSshKey.mockImplementationOnce(failWith("invalidSshKey"));
        await importFile();
        expectImportFailureCallout("invalidSshKey");

        await component.onChooseFileClicked({ click: jest.fn() } as any);
        component.sshKeyForm.markAllAsTouched();
        fixture.detectChanges();
        expectImportErrorInCard("sshKeyImportRequired");

        sshImportPromptService.importSshKey.mockImplementationOnce(failWith("invalidSshKey"));
        await importFile();
        await component.setKeyMode("generate");
        await component.setKeyMode("import");
        component.sshKeyForm.markAllAsTouched();
        fixture.detectChanges();
        expectImportErrorInCard("sshKeyImportRequired");
        expect(query("import-failure")).toBeNull();
      });

      it("shows the import required error in red in the card once Save marks the form touched", () => {
        expect(query("import-error")).toBeNull();

        component.sshKeyForm.markAllAsTouched();
        fixture.detectChanges();

        expectImportErrorInCard("sshKeyImportRequired");
        expect(query("import-error").nativeElement.querySelector("p").classList).toContain(
          "tw-text-danger",
        );
        expect(query("import-failure")).toBeNull();
      });

      it("does not count the missing key as a field for the form's attention toast", () => {
        const errors = component.sshKeyForm.controls.privateKey.errors;

        expect(errors?.required).toBe(true);
        expect(errors?.fieldCount).toBe(0);
      });
    });

    it("regenerates a key and becomes valid when switching back to generate", async () => {
      await component.setKeyMode("import");
      (generate_ssh_key as unknown as jest.Mock).mockClear();
      expect(component.sshKeyForm.invalid).toBe(true);

      await component.setKeyMode("generate");
      fixture.detectChanges();

      expect(generate_ssh_key).toHaveBeenCalledTimes(1);
      expect(component.sshKeyForm.value.privateKey).toBe("genPriv");
      expect(component.sshKeyForm.valid).toBe(true);
      expect(fixture.debugElement.query(By.css('[data-testid="generate-key"]'))).not.toBeNull();
    });
  });

  it("hides the mode toggle for an existing key", async () => {
    cipherFormContainer.getInitialCipherView.mockReturnValue(null);
    fixture.componentRef.setInput("originalCipherView", {
      edit: true,
      sshKey: { privateKey: "o1", publicKey: "o2", keyFingerprint: "o3" },
    });
    platformUtilsService.getClientType.mockReturnValue(ClientType.Desktop);

    await component.ngOnInit();
    fixture.detectChanges();

    expect(fixture.debugElement.query(By.css('[data-testid="key-mode"]'))).toBeNull();
  });
});
