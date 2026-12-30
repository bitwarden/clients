import { CurrencyPipe } from "@angular/common";
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  untracked,
} from "@angular/core";
import { takeUntilDestroyed, toSignal } from "@angular/core/rxjs-interop";
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  ValidatorFn,
  Validators,
} from "@angular/forms";
import { map } from "rxjs";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { OrganizationId } from "@bitwarden/common/types/guid";
import { SyncService } from "@bitwarden/common/vault/abstractions/sync/sync.service.abstraction";
import {
  AsyncActionsModule,
  ButtonModule,
  CheckboxModule,
  DialogService,
  FormFieldModule,
  ToastService,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { OrganizationBillingClient } from "../clients";

export interface PrivilegedControlsSubscriptionOptions {
  interval: "year" | "month";
  seatCount: number;
  maxAutoscaleSeats: number | undefined;
  passwordManagerSeats: number;
  passwordManagerMaxAutoscaleSeats: number | undefined;
  seatPrice: number;
}

@Component({
  selector: "app-privileged-controls-adjust-subscription",
  templateUrl: "./privileged-controls-adjust-subscription.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    FormFieldModule,
    CheckboxModule,
    ButtonModule,
    AsyncActionsModule,
    I18nPipe,
    CurrencyPipe,
  ],
})
export class PrivilegedControlsAdjustSubscriptionComponent {
  private readonly organizationBillingClient = inject(OrganizationBillingClient);
  private readonly i18nService = inject(I18nService);
  private readonly toastService = inject(ToastService);
  private readonly dialogService = inject(DialogService);
  private readonly syncService = inject(SyncService);
  private readonly formBuilder = inject(FormBuilder);

  readonly organizationId = input.required<OrganizationId>();
  readonly options = input.required<PrivilegedControlsSubscriptionOptions>();
  readonly disabled = input(false);
  readonly adjusted = output<void>();

  /**
   * `undefined` rather than `false` when enabled, because `bitFormButton` stops following the form's
   * in-flight state once its `disabled` input is `false`.
   */
  protected readonly removeButtonDisabled = computed(() => this.disabled() || undefined);

  protected readonly formGroup = this.formBuilder.nonNullable.group({
    seatCount: this.formBuilder.control<number | null>(null),
    limitSeats: false,
    maxAutoscaleSeats: this.formBuilder.control<number | null>({ value: null, disabled: true }),
  });

  protected readonly formValue = toSignal(
    this.formGroup.valueChanges.pipe(map(() => this.formGroup.getRawValue())),
    { initialValue: this.formGroup.getRawValue() },
  );

  protected readonly seatTotalCost = computed(
    () => (this.formValue().seatCount ?? 0) * this.options().seatPrice,
  );

  protected readonly maxSeatTotalCost = computed(
    () => (this.formValue().maxAutoscaleSeats ?? 0) * this.options().seatPrice,
  );

  protected readonly unchanged = computed(() => {
    const options = this.options();
    const value = this.formValue();
    const limitSeats = options.maxAutoscaleSeats != null;
    return (
      value.seatCount === options.seatCount &&
      value.limitSeats === limitSeats &&
      (!limitSeats || value.maxAutoscaleSeats === options.maxAutoscaleSeats)
    );
  });

  constructor() {
    effect(() => {
      const options = this.options();
      untracked(() => this.resetForm(options));
    });

    effect(() => {
      const disabled = this.disabled();
      untracked(() => this.applyDisabled(disabled));
    });

    this.formGroup.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.updateSeatLimitControl());
  }

  protected readonly submit = async () => {
    this.formGroup.markAllAsTouched();

    const { seatCount, limitSeats, maxAutoscaleSeats } = this.formGroup.getRawValue();

    if (this.formGroup.invalid || seatCount == null || this.unchanged()) {
      return;
    }

    await this.organizationBillingClient.updatePrivilegedControlsSubscription(
      this.organizationId(),
      {
        seatAdjustment: seatCount - this.options().seatCount,
        maxAutoscaleSeats: limitSeats ? maxAutoscaleSeats : null,
      },
    );

    this.toastService.showToast({
      variant: "success",
      message: this.i18nService.t("subscriptionUpdated"),
    });

    this.adjusted.emit();
  };

  protected readonly remove = async () => {
    const confirmed = await this.dialogService.openSimpleDialog({
      title: { key: "removePrivilegedControls" },
      content: { key: "removePrivilegedControlsConfirmation" },
      acceptButtonText: { key: "remove" },
      type: "warning",
    });

    if (!confirmed) {
      return;
    }

    await this.organizationBillingClient.removePrivilegedControls(this.organizationId());

    this.toastService.showToast({
      variant: "success",
      message: this.i18nService.t("privilegedControlsRemoved"),
    });

    await this.syncService.fullSync(true);

    this.adjusted.emit();
  };

  private resetForm(options: PrivilegedControlsSubscriptionOptions) {
    this.formGroup.controls.seatCount.setValidators([
      Validators.required,
      Validators.min(1),
      Validators.max(options.passwordManagerSeats),
      this.wholeNumberValidator,
    ]);
    this.formGroup.patchValue({
      seatCount: options.seatCount,
      limitSeats: options.maxAutoscaleSeats != null,
      maxAutoscaleSeats: options.maxAutoscaleSeats ?? null,
    });
  }

  /**
   * Disables without emitting, so updateSeatLimitControl cannot re-enable the seat limit. Enabling
   * emits, so updateSeatLimitControl restores the seat limit to match the limit checkbox.
   */
  private applyDisabled(disabled: boolean) {
    if (disabled) {
      this.formGroup.disable({ emitEvent: false });
    } else {
      this.formGroup.enable();
    }
  }

  private updateSeatLimitControl() {
    const { limitSeats, seatCount } = this.formGroup.getRawValue();
    const control = this.formGroup.controls.maxAutoscaleSeats;

    if (limitSeats && !this.disabled()) {
      const passwordManagerLimit = this.options().passwordManagerMaxAutoscaleSeats;
      control.setValidators([
        Validators.required,
        Validators.min(seatCount ?? 0),
        ...(passwordManagerLimit == null ? [] : [Validators.max(passwordManagerLimit)]),
        this.wholeNumberValidator,
      ]);
      control.enable({ emitEvent: false });
    } else {
      control.disable({ emitEvent: false });
    }

    control.updateValueAndValidity({ emitEvent: false });
  }

  private readonly wholeNumberValidator: ValidatorFn = (
    control: AbstractControl,
  ): ValidationErrors | null => {
    const value = control.value;
    if (value == null || value === "" || Number.isInteger(value)) {
      return null;
    }
    return { wholeNumber: { message: this.i18nService.t("integerInputError") } };
  };
}
