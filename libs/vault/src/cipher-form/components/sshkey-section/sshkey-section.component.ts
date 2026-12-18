// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { CommonModule } from "@angular/common";
import { Component, computed, effect, inject, input, OnInit, signal } from "@angular/core";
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
  IconComponent,
  IconButtonModule,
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
  hintKey: string;
}

const KEY_ALGORITHM_OPTIONS: KeyAlgorithmOption[] = [
  { value: "Ed25519", labelKey: "sshKeyTypeEd25519", hintKey: "sshKeyTypeEd25519Hint" },
  { value: "Rsa3072", labelKey: "sshKeyTypeRsa3072", hintKey: "sshKeyTypeRsa3072Hint" },
  { value: "Rsa4096", labelKey: "sshKeyTypeRsa4096", hintKey: "sshKeyTypeRsa4096Hint" },
];

const ECDSA_KEY_ALGORITHM_OPTIONS: KeyAlgorithmOption[] = [
  { value: "EcdsaP256", labelKey: "sshKeyTypeEcdsaP256", hintKey: "sshKeyTypeEcdsaP256Hint" },
  { value: "EcdsaP384", labelKey: "sshKeyTypeEcdsaP384", hintKey: "sshKeyTypeEcdsaHint" },
  { value: "EcdsaP521", labelKey: "sshKeyTypeEcdsaP521", hintKey: "sshKeyTypeEcdsaHint" },
];

const POST_QUANTUM_OPTION: KeyAlgorithmOption = {
  value: POST_QUANTUM_KEY_ALGORITHM,
  labelKey: "sshKeyTypeMlDsa44Ed25519",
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

/** Reads the modulus size in bits from the base64 blob of an `ssh-rsa` public key. */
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

  // Fields are the key type, the public exponent and the modulus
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
    ButtonModule,
    CalloutModule,
    ToggleGroupModule,
    JslibModule,
    CommonModule,
  ],
})
export class SshKeySectionComponent implements OnInit {
  readonly originalCipherView = input<CipherView | null>(null);

  private readonly filePickerPopout = inject<FilePickerPopout>(FILE_PICKER_POPOUT);
  private readonly i18nService = inject(I18nService);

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

  /** True while a new key is being created, as opposed to viewing an existing key */
  readonly isNewKey = signal(false);

  /** True once a key has been imported in import mode, which reveals the key fields */
  readonly keyImported = signal(false);

  /** Key type and truncated fingerprint shown on the result card, or null when there is no result to show */
  readonly importedKeySummary = signal<string | null>(null);

  /** Inline message for the drop zone, kept until the next import starts or succeeds */
  readonly importError = signal<string | null>(null);

  /** Last failed import, shown in an error callout until the next import starts or succeeds */
  readonly importFailure = signal<{ message: string; wrongPassword: boolean } | null>(null);

  /** Runs the last import again, so the password prompt can be reopened after a wrong password */
  private retryImport: (() => Promise<SshKeyData | null>) | null = null;

  /** Screen reader announcement for the last generate or import */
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

    if (hasKey(sshKeyView)) {
      this.setInitialValues(sshKeyView);
    } else {
      this.isNewKey.set(true);
      if (this.sshKeyForm.controls.keyMode.value === "import") {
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

  async setKeyMode(mode: KeyMode) {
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

  async importSshKeyFromClipboard() {
    this.clearImportErrors();
    if (this.platformUtilsService.getClientType() === ClientType.Web) {
      // The web client has no native clipboard reader, so ask the browser (it prompts for permission)
      let text: string;
      try {
        text = await navigator.clipboard.readText();
      } catch {
        this.reportClipboardUnavailable();
        return;
      }
      if (text.trim() === "") {
        this.reportClipboardUnavailable();
        return;
      }
      await this.runImport(() =>
        this.sshImportPromptService.importSshKey(text, this.onImportFailure),
      );
      return;
    }
    await this.runImport(() =>
      this.sshImportPromptService.importSshKeyFromClipboard(this.onImportFailure),
    );
  }

  /** Reopens the password prompt for the key that failed with a wrong password */
  async onReenterPasswordClicked() {
    if (this.retryImport == null) {
      return;
    }
    this.clearImportErrors();
    this.applyImportedKey(await this.retryImport());
  }

  async onChooseFileClicked(fileInput: HTMLInputElement) {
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
    this.clearImportErrors();
    const file = event.dataTransfer?.files?.[0];
    if (file != null) {
      await this.importFromFile(file);
    }
  }

  /** Returns to the empty drop zone and drops the imported key so it can't be saved */
  onReplaceKeyClicked() {
    this.clearImportErrors();
    this.clearImportedKey();
    this.sshKeyForm.controls.privateKey.markAsUntouched();
  }

  private readonly onImportFailure: SshImportFailureHandler = (message, reason) =>
    this.importFailure.set({ message, wrongPassword: reason === "wrongPassword" });

  private clearImportErrors() {
    this.importError.set(null);
    this.importFailure.set(null);
  }

  private async runImport(startImport: () => Promise<SshKeyData | null>) {
    this.retryImport = startImport;
    this.applyImportedKey(await startImport());
  }

  private async importFromFile(file: File) {
    this.clearImportErrors();
    const text = await file.text();
    await this.runImport(() =>
      this.sshImportPromptService.importSshKey(text, this.onImportFailure),
    );
  }

  private applyImportedKey(key: SshKeyData | null) {
    if (key == null) {
      this.clearImportedKey();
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

  /** Drops any previously imported key so a failed or cancelled import can't leave stale data to save */
  private clearImportedKey() {
    this.keyImported.set(false);
    this.importedKeySummary.set(null);
    this.statusMessage.set("");
    this.sshKeyForm.patchValue({ privateKey: "", publicKey: "", keyFingerprint: "" });
    this.sshKeyForm.controls.privateKey.updateValueAndValidity();
  }

  private reportClipboardUnavailable() {
    this.clearImportedKey();
    const message = this.i18nService.t("sshKeyClipboardUnavailable");
    this.importError.set(message);
    this.toastService.showToast({ variant: "error", title: "", message });
  }

  /** The message to show in the drop zone: the last failed import, or the prompt to import after Save */
  importErrorMessage(): string | null {
    return (
      this.importError() ??
      (this.showImportRequiredError() ? this.i18nService.t("sshKeyImportRequired") : null)
    );
  }

  /** True when Save was attempted in import mode before a key was imported */
  showImportRequiredError(): boolean {
    const privateKey = this.sshKeyForm.controls.privateKey;
    return (
      this.sshKeyForm.controls.keyMode.value === "import" &&
      privateKey.touched &&
      privateKey.hasError("required")
    );
  }

  async onGenerateClicked() {
    if (!(await this.generateSshKey())) {
      return;
    }
    this.statusMessage.set(
      this.i18nService.t(
        "sshKeyGenerated",
        this.i18nService.t(this.selectedAlgorithmOption().labelKey),
      ),
    );
  }

  private async generateSshKey(): Promise<boolean> {
    try {
      await firstValueFrom(this.sdkService.client$);
      const sshKey = generate_ssh_key(this.sshKeyForm.controls.keyAlgorithm.value);
      this.sshKeyForm.patchValue({
        privateKey: sshKey.privateKey,
        publicKey: sshKey.publicKey,
        keyFingerprint: sshKey.fingerprint,
      });
      return true;
    } catch {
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
