import { CurrencyPipe } from "@angular/common";
import { ChangeDetectionStrategy, Component, computed, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from "@angular/forms";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import {
  AsyncActionsModule,
  ButtonModule,
  DIALOG_DATA,
  DialogModule,
  DialogRef,
  DialogService,
  FormFieldModule,
  ToastService,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { DesktopPremiumBillingService } from "../premium-billing.service";

import { PremiumBillingDialogResult } from "./cancel-premium-subscription-dialog.component";

export const StorageAdjustment = Object.freeze({
  Add: "add",
  Remove: "remove",
} as const);
export type StorageAdjustment = (typeof StorageAdjustment)[keyof typeof StorageAdjustment];

export type AdjustPremiumStorageDialogParams =
  | {
      type: typeof StorageAdjustment.Add;
      /** Additional GB already purchased on top of the plan's included storage. */
      purchased: number;
      /** Most additional GB that can still be purchased. */
      maxAddable: number;
      /** Annual price per additional GB. */
      pricePerGb: number;
    }
  | {
      type: typeof StorageAdjustment.Remove;
      purchased: number;
      /** Most GB that can be removed without dropping below what is in use. */
      maxRemovable: number;
    };

/**
 * Adds or removes purchased storage on the individual Premium subscription. The server charges the
 * payment method on file (or credits the account), so no payment entry is needed here.
 */
@Component({
  selector: "app-adjust-premium-storage-dialog",
  templateUrl: "adjust-premium-storage-dialog.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AsyncActionsModule,
    ButtonModule,
    CurrencyPipe,
    DialogModule,
    FormFieldModule,
    I18nPipe,
    ReactiveFormsModule,
    TypographyModule,
  ],
})
export class AdjustPremiumStorageDialogComponent {
  private readonly params = inject<AdjustPremiumStorageDialogParams>(DIALOG_DATA);
  private readonly billingService = inject(DesktopPremiumBillingService);
  private readonly dialogRef = inject<DialogRef<PremiumBillingDialogResult>>(DialogRef);
  private readonly i18nService = inject(I18nService);
  private readonly logService = inject(LogService);
  private readonly toastService = inject(ToastService);

  protected readonly Result = PremiumBillingDialogResult;
  protected readonly adding = this.params.type === StorageAdjustment.Add;
  protected readonly pricePerGb =
    this.params.type === StorageAdjustment.Add ? this.params.pricePerGb : 0;

  private readonly max =
    this.params.type === StorageAdjustment.Add ? this.params.maxAddable : this.params.maxRemovable;

  protected readonly formGroup = new FormGroup({
    amount: new FormControl<number>(1, {
      nonNullable: true,
      validators: [Validators.required, Validators.min(1), Validators.max(this.max)],
    }),
  });

  private readonly amount = toSignal(this.formGroup.controls.amount.valueChanges, {
    initialValue: this.formGroup.controls.amount.value,
  });

  protected readonly total = computed(() => (this.amount() ?? 0) * this.pricePerGb);

  protected readonly submit = async (): Promise<void> => {
    this.formGroup.markAllAsTouched();
    if (this.formGroup.invalid) {
      return;
    }
    const amount = this.formGroup.controls.amount.value;
    const next = this.adding ? this.params.purchased + amount : this.params.purchased - amount;

    try {
      await this.billingService.updateAdditionalStorage(next);
    } catch (error: unknown) {
      this.logService.error("[AdjustPremiumStorageDialog] Storage update failed", error);
      this.toastService.showToast({
        variant: "error",
        title: this.i18nService.t("errorOccurred"),
        message: this.i18nService.t("unexpectedError"),
      });
      return;
    }

    this.toastService.showToast({
      variant: "success",
      title: "",
      message: this.i18nService.t("adjustedStorage", amount),
    });
    await this.dialogRef.close(PremiumBillingDialogResult.Submitted);
  };

  static open(dialogService: DialogService, data: AdjustPremiumStorageDialogParams) {
    return dialogService.open<PremiumBillingDialogResult, AdjustPremiumStorageDialogParams>(
      AdjustPremiumStorageDialogComponent,
      { data },
    );
  }
}
