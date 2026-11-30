import { ChangeDetectionStrategy, Component, computed, inject, signal } from "@angular/core";
import { takeUntilDestroyed, toSignal } from "@angular/core/rxjs-interop";
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from "@angular/forms";
import { map } from "rxjs";

import { SdkService } from "@bitwarden/common/platform/abstractions/sdk/sdk.service";
import {
  AsyncActionsModule,
  ButtonModule,
  CalloutModule,
  DIALOG_DATA,
  DialogModule,
  DialogRef,
  DialogService,
  FormFieldModule,
  SelectModule,
  TypographyModule,
} from "@bitwarden/components";
import { ChangeKdfConfirmationComponent } from "@bitwarden/key-management-ui";
// eslint-disable-next-line no-restricted-imports
import { Argon2KdfConfig, KdfConfig, KdfType, PBKDF2KdfConfig } from "@bitwarden/legacy-crypto";
import { I18nPipe } from "@bitwarden/ui-common";

export type ChangeKdfDialogData = Readonly<{ kdfConfig: KdfConfig }>;

type KdfOption = Readonly<{ name: string; value: KdfType }>;

const ALL_KDF_OPTIONS: readonly KdfOption[] = Object.freeze([
  { name: "PBKDF2 SHA-256", value: KdfType.PBKDF2_SHA256 },
  { name: "Argon2id", value: KdfType.Argon2id },
]);

function defaultKdfConfig(kdfType: KdfType): KdfConfig {
  return kdfType === KdfType.Argon2id
    ? Argon2KdfConfig.createDefault()
    : PBKDF2KdfConfig.createDefault();
}

/**
 * Picks the KDF algorithm and parameters, then hands off to the shared
 * {@link ChangeKdfConfirmationComponent}, which re-authenticates with the master password and asks
 * the SDK to change the KDF. No key derivation happens here.
 *
 * Desktop counterpart of the web ChangeKdfComponent form, laid out as a dialog for the settings page.
 */
@Component({
  selector: "app-settings-webauthn-keys-rotation-change-kdf-dialog",
  templateUrl: "change-kdf-dialog.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    AsyncActionsModule,
    ButtonModule,
    CalloutModule,
    DialogModule,
    FormFieldModule,
    SelectModule,
    TypographyModule,
    I18nPipe,
  ],
})
export class ChangeKdfDialogComponent {
  private readonly data = inject<ChangeKdfDialogData>(DIALOG_DATA);
  private readonly dialogRef = inject(DialogRef);
  private readonly dialogService = inject(DialogService);
  private readonly sdkService = inject(SdkService);

  protected readonly KdfType = KdfType;
  protected readonly PBKDF2_ITERATIONS = PBKDF2KdfConfig.ITERATIONS;
  protected readonly ARGON2_ITERATIONS = Argon2KdfConfig.ITERATIONS;
  protected readonly ARGON2_MEMORY = Argon2KdfConfig.MEMORY;
  protected readonly ARGON2_PARALLELISM = Argon2KdfConfig.PARALLELISM;

  /** Algorithms the SDK reports as compliant for this environment (FIPS drops Argon2id). */
  protected readonly kdfOptions = toSignal(
    this.sdkService.client$.pipe(
      map((client) => {
        const cipherSuite = client.crypto_cipher_suite();
        return ALL_KDF_OPTIONS.filter((option) =>
          cipherSuite.is_kdf_compliant(defaultKdfConfig(option.value).toSdkConfig()),
        );
      }),
    ),
    { initialValue: [] as KdfOption[] },
  );

  protected readonly form = new FormGroup({
    kdf: new FormControl<KdfType>(this.data.kdfConfig.kdfType, { nonNullable: true }),
    iterations: new FormControl<number | null>(null),
    memory: new FormControl<number | null>(null),
    parallelism: new FormControl<number | null>(null),
  });

  protected readonly kdfType = signal<KdfType>(this.data.kdfConfig.kdfType);
  protected readonly isArgon2 = computed(() => this.kdfType() === KdfType.Argon2id);

  constructor() {
    this.applyConfig(this.data.kdfConfig);
    this.form.controls.kdf.valueChanges.pipe(takeUntilDestroyed()).subscribe((kdfType) => {
      this.applyConfig(defaultKdfConfig(kdfType));
    });
  }

  protected readonly submit = async (): Promise<void> => {
    this.form.markAllAsTouched();
    if (this.form.invalid) {
      return;
    }

    const { iterations, memory, parallelism } = this.form.getRawValue();
    const kdfConfig: KdfConfig = this.isArgon2()
      ? new Argon2KdfConfig(iterations!, memory!, parallelism!)
      : new PBKDF2KdfConfig(iterations!);

    await this.dialogRef.close();
    this.dialogService.open(ChangeKdfConfirmationComponent, { data: { kdfConfig } });
  };

  private applyConfig(config: KdfConfig): void {
    this.kdfType.set(config.kdfType);
    const { iterations, memory, parallelism } = this.form.controls;
    if (config instanceof Argon2KdfConfig) {
      iterations.setValidators(this.rangeValidators(Argon2KdfConfig.ITERATIONS));
      memory.setValidators(this.rangeValidators(Argon2KdfConfig.MEMORY));
      parallelism.setValidators(this.rangeValidators(Argon2KdfConfig.PARALLELISM));
      this.form.patchValue(
        {
          iterations: config.iterations,
          memory: config.memory,
          parallelism: config.parallelism,
        },
        { emitEvent: false },
      );
    } else {
      iterations.setValidators(this.rangeValidators(PBKDF2KdfConfig.ITERATIONS));
      memory.clearValidators();
      parallelism.clearValidators();
      this.form.patchValue(
        { iterations: config.iterations, memory: null, parallelism: null },
        { emitEvent: false },
      );
    }
    iterations.updateValueAndValidity({ emitEvent: false });
    memory.updateValueAndValidity({ emitEvent: false });
    parallelism.updateValueAndValidity({ emitEvent: false });
  }

  private rangeValidators(range: { min: number; max: number }) {
    return [Validators.required, Validators.min(range.min), Validators.max(range.max)];
  }

  static open(dialogService: DialogService, data: ChangeKdfDialogData) {
    return dialogService.open<void, ChangeKdfDialogData>(ChangeKdfDialogComponent, { data });
  }
}
