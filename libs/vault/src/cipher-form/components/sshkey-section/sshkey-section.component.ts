// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { CommonModule } from "@angular/common";
import {
  ChangeDetectorRef,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  input,
  OnDestroy,
  OnInit,
  signal,
} from "@angular/core";
import { takeUntilDestroyed, toSignal } from "@angular/core/rxjs-interop";
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  ValidatorFn,
} from "@angular/forms";
import { firstValueFrom } from "rxjs";

import { JslibModule } from "@bitwarden/angular/jslib.module";
import { ClientType } from "@bitwarden/common/enums";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { SdkService } from "@bitwarden/common/platform/abstractions/sdk/sdk.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { SshKeyData } from "@bitwarden/common/vault/models/data/ssh-key.data";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { SshKeyView } from "@bitwarden/common/vault/models/view/ssh-key.view";
import {
  ButtonModule,
  CalloutModule,
  CardComponent,
  FormFieldModule,
  IconButtonModule,
  IconComponent,
  LinkModule,
  SectionHeaderComponent,
  SelectModule,
  ToastService,
  ToggleGroupModule,
  TypographyModule,
} from "@bitwarden/components";
import { generate_ssh_key, KeyAlgorithm } from "@bitwarden/sdk-internal";

import {
  SshImportFailureHandler,
  SshImportPromptService,
} from "../../../services/ssh-import-prompt.service";
import { FILE_PICKER_POPOUT, FilePickerPopout } from "../../abstractions/file-picker-popout";
import { CipherFormContainer } from "../../cipher-form-container";

const DEFAULT_KEY_ALGORITHM: KeyAlgorithm = "Ed25519";
type KeyMode = "generate" | "import";

const POST_QUANTUM_KEY_ALGORITHM: KeyAlgorithm = "MlDsa44Ed25519";

const MAX_ENCRYPTED_PRIVATE_KEY_LENGTH = 5000;

const MAX_IMPORT_FILE_BYTES = 64 * 1024;

/**
 * Estimates the length of the AES-CBC-HMAC encrypted string for a plaintext of the given length:
 * "2." + base64(iv) + "|" + base64(padded ciphertext) + "|" + base64(mac).
 */
const estimateEncryptedLength = (plainLength: number) => {
  const cipherBytes = (Math.floor(plainLength / 16) + 1) * 16;
  return 2 + 24 + 1 + 4 * Math.ceil(cipherBytes / 3) + 1 + 44;
};

interface KeyAlgorithmOption {
  value: KeyAlgorithm;
  labelKey: string;
  /** Plain algorithm name for screen reader announcements, without label suffixes like "(recommended)" */
  nameKey: string;
  hintKey: string;
}

const KEY_ALGORITHM_OPTIONS: KeyAlgorithmOption[] = [
  {
    value: "Ed25519",
    labelKey: "sshKeyTypeEd25519",
    nameKey: "sshKeyImportedTypeEd25519",
    hintKey: "sshKeyTypeEd25519Hint",
  },
  {
    value: "Rsa3072",
    labelKey: "sshKeyTypeRsa3072",
    nameKey: "sshKeyTypeRsa3072",
    hintKey: "sshKeyTypeRsa3072Hint",
  },
  {
    value: "Rsa4096",
    labelKey: "sshKeyTypeRsa4096",
    nameKey: "sshKeyTypeRsa4096",
    hintKey: "sshKeyTypeRsa4096Hint",
  },
];

const ECDSA_KEY_ALGORITHM_OPTIONS: KeyAlgorithmOption[] = [
  {
    value: "EcdsaP256",
    labelKey: "sshKeyTypeEcdsaP256",
    nameKey: "sshKeyTypeEcdsaP256",
    hintKey: "sshKeyTypeEcdsaP256Hint",
  },
  {
    value: "EcdsaP384",
    labelKey: "sshKeyTypeEcdsaP384",
    nameKey: "sshKeyTypeEcdsaP384",
    hintKey: "sshKeyTypeEcdsaHint",
  },
  {
    value: "EcdsaP521",
    labelKey: "sshKeyTypeEcdsaP521",
    nameKey: "sshKeyTypeEcdsaP521",
    hintKey: "sshKeyTypeEcdsaHint",
  },
];

const POST_QUANTUM_OPTION: KeyAlgorithmOption = {
  value: POST_QUANTUM_KEY_ALGORITHM,
  labelKey: "sshKeyTypeMlDsa44Ed25519",
  nameKey: "sshKeyTypeMlDsa44Ed25519",
  hintKey: "sshKeyTypeMlDsa44Ed25519Hint",
};

const IMPORTED_KEY_TYPE_LABEL_KEYS: Record<string, string> = {
  "ssh-ed25519": "sshKeyImportedTypeEd25519",
  "ecdsa-sha2-nistp256": "sshKeyTypeEcdsaP256",
  "ecdsa-sha2-nistp384": "sshKeyTypeEcdsaP384",
  "ecdsa-sha2-nistp521": "sshKeyTypeEcdsaP521",
  "ssh-mldsa44-ed25519": "sshKeyTypeMlDsa44Ed25519",
};

const MAX_FINGERPRINT_SUMMARY_LENGTH = 20;

const rsaModulusBits = (publicKeyBlob: string): number | null => {
  const blob = Utils.fromB64ToArray(publicKeyBlob);
  const view = new DataView(blob.buffer, blob.byteOffset, blob.byteLength);
  let offset = 0;
  const readField = (): Uint8Array | null => {
    if (offset + 4 > blob.length) {
      return null;
    }
    const start = offset + 4;
    offset = start + view.getUint32(offset);
    return offset > blob.length ? null : blob.subarray(start, offset);
  };

  readField();
  readField();
  const modulus = readField();
  const firstSignificant = modulus?.findIndex((byte) => byte !== 0) ?? -1;
  if (modulus == null || firstSignificant === -1) {
    return null;
  }
  return (modulus.length - firstSignificant - 1) * 8 + 32 - Math.clz32(modulus[firstSignificant]);
};

/**
 * Required check that reports no invalid field to the form's "fields need attention" toast,
 * because the import area already shows its own message.
 */
const importedKeyRequired: ValidatorFn = (control: AbstractControl): ValidationErrors | null =>
  control.value ? null : { required: true, fieldCount: 0 };

const truncateFingerprint = (fingerprint: string) =>
  fingerprint.length > MAX_FINGERPRINT_SUMMARY_LENGTH
    ? `${fingerprint.slice(0, MAX_FINGERPRINT_SUMMARY_LENGTH - 1)}…`
    : fingerprint;

// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  selector: "vault-sshkey-section",
  templateUrl: "./sshkey-section.component.html",
  imports: [
    CardComponent,
    TypographyModule,
    FormFieldModule,
    ReactiveFormsModule,
    SelectModule,
    SectionHeaderComponent,
    IconButtonModule,
    IconComponent,
    LinkModule,
    ButtonModule,
    CalloutModule,
    ToggleGroupModule,
    JslibModule,
    CommonModule,
  ],
})
export class SshKeySectionComponent implements OnInit, OnDestroy {
  readonly originalCipherView = input<CipherView | null>(null);

  private readonly filePickerPopout = inject<FilePickerPopout>(FILE_PICKER_POPOUT);
  private readonly i18nService = inject(I18nService);
  private readonly logService = inject(LogService);
  private readonly changeDetectorRef = inject(ChangeDetectorRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  private readonly privateKeyFitsServerLimit: ValidatorFn = (
    control: AbstractControl,
  ): ValidationErrors | null =>
    estimateEncryptedLength((control.value ?? "").length) > MAX_ENCRYPTED_PRIVATE_KEY_LENGTH
      ? { privateKeyTooLarge: { message: this.i18nService.t("sshKeyTooLarge") } }
      : null;

  /**
   * All form fields associated with the ssh key
   *
   * Note: `as` is used to assert the type of the form control,
   * leaving as just null gets inferred as `unknown`
   */
  sshKeyForm = this.formBuilder.group({
    privateKey: ["", this.privateKeyFitsServerLimit],
    publicKey: [""],
    keyFingerprint: [""],
    keyAlgorithm: this.formBuilder.control<KeyAlgorithm>(DEFAULT_KEY_ALGORITHM),
    keyMode: ["generate" as KeyMode],
  });

  readonly isNewKey = signal(false);

  readonly keyImported = signal(false);

  readonly importedKeySummary = signal<string | null>(null);

  readonly importError = signal<string | null>(null);

  readonly importFailure = signal<string | null>(null);

  /** Identifies the latest generate or import request, so a slower earlier one can't overwrite newer state */
  private requestId = 0;

  /** The import currently running, if any, so imports can't overlap */
  private inFlightImportId: number | null = null;

  readonly statusMessage = signal("");

  private readonly postQuantumEnabled = toSignal(
    this.configService.getFeatureFlag$(FeatureFlag.PostQuantumSshKeys),
    { initialValue: false },
  );

  private readonly ecdsaEnabled = toSignal(
    this.configService.getFeatureFlag$(FeatureFlag.SSHecdsa),
    {
      initialValue: false,
    },
  );

  readonly keyAlgorithmOptions = computed(() => [
    ...KEY_ALGORITHM_OPTIONS,
    ...(this.ecdsaEnabled() ? ECDSA_KEY_ALGORITHM_OPTIONS : []),
    ...(this.postQuantumEnabled() ? [POST_QUANTUM_OPTION] : []),
  ]);

  selectedAlgorithmOption(): KeyAlgorithmOption {
    const selected = this.sshKeyForm.controls.keyAlgorithm.value;
    return this.keyAlgorithmOptions().find((o) => o.value === selected) ?? KEY_ALGORITHM_OPTIONS[0];
  }

  readonly showImport = computed(() => {
    return (
      // Web does not support clipboard access
      this.platformUtilsService.getClientType() !== ClientType.Web &&
      // null means a new cipher is being created, which always has edit access
      (this.originalCipherView() == null || this.originalCipherView()!.edit)
    );
  });

  constructor(
    private cipherFormContainer: CipherFormContainer,
    private formBuilder: FormBuilder,
    private sdkService: SdkService,
    private sshImportPromptService: SshImportPromptService,
    private platformUtilsService: PlatformUtilsService,
    private configService: ConfigService,
    private toastService: ToastService,
  ) {
    this.cipherFormContainer.registerChildForm("sshKeyDetails", this.sshKeyForm);
    this.sshKeyForm.controls.keyAlgorithm.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      if (this.isNewKey() && this.sshKeyForm.controls.keyMode.value === "generate") {
        void this.onGenerateClicked();
      }
    });
    effect(() => {
      const algorithm = this.sshKeyForm.controls.keyAlgorithm;
      if (!this.keyAlgorithmOptions().some((o) => o.value === algorithm.value)) {
        algorithm.setValue(DEFAULT_KEY_ALGORITHM);
      }
    });
    this.sshKeyForm.valueChanges.pipe(takeUntilDestroyed()).subscribe((value) => {
      const data = new SshKeyView();
      data.privateKey = value.privateKey;
      data.publicKey = value.publicKey;
      data.keyFingerprint = value.keyFingerprint;
      this.cipherFormContainer.patchCipher((cipher) => {
        cipher.sshKey = data;
        return cipher;
      });
    });
  }

  async ngOnInit() {
    const prefillCipher = this.cipherFormContainer.getInitialCipherView();
    const hasKey = (view?: SshKeyView | null) => !!(view?.privateKey || view?.publicKey);
    const sshKeyView = hasKey(prefillCipher?.sshKey)
      ? prefillCipher.sshKey
      : this.originalCipherView()?.sshKey;
    const continueImport =
      this.filePickerPopout.startsInImportMode() && !hasKey(this.originalCipherView()?.sshKey);

    if (hasKey(sshKeyView) && !continueImport) {
      this.setInitialValues(sshKeyView);
    } else {
      this.isNewKey.set(true);
      if (continueImport || this.sshKeyForm.controls.keyMode.value === "import") {
        await this.setKeyMode("import");
      } else {
        await this.generateSshKey();
      }
      this.statusMessage.set("");
    }
  }

  /** Set form initial form values from the current cipher */
  private setInitialValues(sshKeyView: SshKeyView) {
    const { privateKey, publicKey, keyFingerprint } = sshKeyView;

    this.sshKeyForm.patchValue({
      privateKey,
      publicKey,
      keyFingerprint,
    });
  }

  ngOnDestroy() {
    this.requestId++;
    this.inFlightImportId = null;
  }

  async setKeyMode(mode: KeyMode) {
    this.requestId++;
    this.inFlightImportId = null;
    this.sshKeyForm.controls.keyMode.setValue(mode);
    this.statusMessage.set("");
    this.clearImportErrors();
    const privateKey = this.sshKeyForm.controls.privateKey;
    if (mode === "import") {
      // Drop the generated key so a key that was never imported can't be saved by accident
      this.keyImported.set(false);
      this.importedKeySummary.set(null);
      this.sshKeyForm.patchValue({ privateKey: "", publicKey: "", keyFingerprint: "" });
      privateKey.setValidators([importedKeyRequired, this.privateKeyFitsServerLimit]);
    } else {
      privateKey.setValidators(this.privateKeyFitsServerLimit);
      await this.generateSshKey();
    }
    privateKey.updateValueAndValidity();
  }

  async onImportFromClipboardClicked() {
    const id = this.beginImport();
    if (id == null) {
      return;
    }
    try {
      this.clearImportErrors();
      let text: string;
      try {
        text = await this.platformUtilsService.readFromClipboard();
      } catch {
        if (!this.isStale(id, "import")) {
          this.reportClipboardUnavailable();
        }
        return;
      }
      if (this.isStale(id, "import")) {
        return;
      }
      if (text == null || text.trim() === "") {
        this.clearImportedKey();
        this.onImportFailureFor(id)(this.i18nService.t("sshKeyEmptyClipboard"));
        return;
      }
      await this.importText(text, id);
    } finally {
      this.endImport(id);
    }
  }

  async onChooseFileClicked(fileInput: HTMLInputElement) {
    if (this.inFlightImportId != null) {
      return;
    }
    this.clearImportErrors();
    if (await this.filePickerPopout.ensureFilePickerAvailable()) {
      fileInput.click();
    }
  }

  async onFileSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (file != null) {
      await this.importFromFile(file);
    }
  }

  async onFileDropped(event: DragEvent) {
    event.preventDefault();
    const file = event.dataTransfer?.files?.[0];
    if (file != null) {
      await this.importFromFile(file);
    }
  }

  onReplaceKeyClicked() {
    this.clearImportErrors();
    this.clearImportedKey();
    this.sshKeyForm.controls.privateKey.markAsUntouched();
    this.focusFirst("choose-file");
  }

  private onImportFailureFor(id: number): SshImportFailureHandler {
    return (message) => {
      if (this.isStale(id, "import")) {
        return;
      }
      this.importFailure.set(message);
    };
  }

  private clearImportErrors() {
    this.importError.set(null);
    this.importFailure.set(null);
  }

  private isStale(id: number, mode: KeyMode) {
    return id !== this.requestId || this.sshKeyForm.controls.keyMode.value !== mode;
  }

  private beginImport(): number | null {
    if (this.inFlightImportId != null) {
      return null;
    }
    const id = ++this.requestId;
    this.inFlightImportId = id;
    return id;
  }

  private endImport(id: number) {
    if (this.inFlightImportId === id) {
      this.inFlightImportId = null;
    }
  }

  private async importText(text: string, id: number) {
    this.clearImportErrors();
    const key = await this.sshImportPromptService.importSshKey(text, this.onImportFailureFor(id));
    if (this.isStale(id, "import")) {
      return;
    }
    this.applyImportedKey(key);
    if (key != null) {
      this.focusFirst("replace-key");
    }
  }

  private async importFromFile(file: File) {
    const id = this.beginImport();
    if (id == null) {
      return;
    }
    try {
      this.clearImportErrors();
      if (file.size > MAX_IMPORT_FILE_BYTES) {
        this.clearImportedKey();
        this.onImportFailureFor(id)(this.i18nService.t("sshKeyTooLarge"));
        return;
      }
      let text: string;
      try {
        text = await file.text();
      } catch {
        if (!this.isStale(id, "import")) {
          this.clearImportedKey();
          this.onImportFailureFor(id)(this.i18nService.t("sshKeyEmptyFile"));
        }
        return;
      }
      if (this.isStale(id, "import")) {
        return;
      }
      await this.importText(text, id);
    } finally {
      this.endImport(id);
    }
  }

  private focusFirst(testId: string) {
    this.changeDetectorRef.detectChanges();
    this.host.nativeElement.querySelector<HTMLElement>(`[data-testid="${testId}"]`)?.focus();
  }

  private applyImportedKey(key: SshKeyData | null) {
    if (key == null) {
      this.resetKeyFields();
      return;
    }
    this.sshKeyForm.patchValue({
      privateKey: key.privateKey,
      publicKey: key.publicKey,
      keyFingerprint: key.keyFingerprint,
    });
    this.clearImportErrors();
    this.keyImported.set(true);
    const privateKey = this.sshKeyForm.controls.privateKey;
    privateKey.updateValueAndValidity();
    if (privateKey.hasError("privateKeyTooLarge")) {
      privateKey.markAsTouched();
      this.importedKeySummary.set(null);
      this.statusMessage.set("");
      return;
    }
    this.importedKeySummary.set(this.summarizeKey(key.publicKey, key.keyFingerprint));
    this.statusMessage.set(this.i18nService.t("sshKeyImportedTitle"));
  }

  private summarizeKey(publicKey: string, fingerprint: string): string {
    const typeLabel = this.keyTypeLabel(publicKey);
    const shortFingerprint = truncateFingerprint(fingerprint);
    return typeLabel == null ? shortFingerprint : `${typeLabel} · ${shortFingerprint}`;
  }

  private keyTypeLabel(publicKey: string): string | null {
    const [type, blob] = publicKey.trim().split(/\s+/);
    if (type === "ssh-rsa") {
      const bits = rsaModulusBits(blob ?? "");
      return bits == null ? null : this.i18nService.t("sshKeyImportedTypeRsa", String(bits));
    }
    const labelKey = IMPORTED_KEY_TYPE_LABEL_KEYS[type];
    return labelKey == null ? null : this.i18nService.t(labelKey);
  }

  /** Drops the imported key so a failed or cancelled import cannot leave stale data to save */
  private clearImportedKey() {
    this.resetKeyFields();
  }

  private resetKeyFields() {
    this.keyImported.set(false);
    this.importedKeySummary.set(null);
    this.statusMessage.set("");
    this.sshKeyForm.patchValue({ privateKey: "", publicKey: "", keyFingerprint: "" });
    this.sshKeyForm.controls.privateKey.updateValueAndValidity();
  }

  private reportClipboardUnavailable() {
    this.clearImportedKey();
    this.importError.set(this.i18nService.t("sshKeyClipboardUnavailable"));
  }

  importErrorMessage(): string | null {
    return (
      this.importError() ??
      (this.importFailure() == null && this.showImportRequiredError()
        ? this.i18nService.t("sshKeyImportRequired")
        : null)
    );
  }

  showImportRequiredError(): boolean {
    const privateKey = this.sshKeyForm.controls.privateKey;
    return (
      this.sshKeyForm.controls.keyMode.value === "import" &&
      privateKey.touched &&
      privateKey.hasError("required")
    );
  }

  async onGenerateClicked() {
    if (this.statusMessage() !== "") {
      // Clearing the live region first makes a repeated announcement of the same text be read again
      this.statusMessage.set("");
      this.changeDetectorRef.detectChanges();
    }
    if (!(await this.generateSshKey())) {
      return;
    }
    this.statusMessage.set(
      this.i18nService.t(
        "sshKeyGenerated",
        this.i18nService.t(this.selectedAlgorithmOption().nameKey),
      ),
    );
  }

  private async generateSshKey(): Promise<boolean> {
    const id = ++this.requestId;
    try {
      await firstValueFrom(this.sdkService.client$);
      if (this.isStale(id, "generate")) {
        return false;
      }
      const sshKey = generate_ssh_key(this.sshKeyForm.controls.keyAlgorithm.value);
      this.keyImported.set(false);
      this.importedKeySummary.set(null);
      this.sshKeyForm.patchValue({
        privateKey: sshKey.privateKey,
        publicKey: sshKey.publicKey,
        keyFingerprint: sshKey.fingerprint,
      });
      return true;
    } catch (error) {
      if (this.isStale(id, "generate")) {
        return false;
      }
      this.logService.error("Failed to generate an SSH key", error);
      if (this.keyImported()) {
        this.clearImportedKey();
      }
      this.statusMessage.set("");
      this.toastService.showToast({
        variant: "error",
        title: "",
        message: this.i18nService.t("unexpectedError"),
      });
      return false;
    }
  }
}
