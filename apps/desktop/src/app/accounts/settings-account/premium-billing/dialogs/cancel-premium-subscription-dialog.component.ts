import { ChangeDetectionStrategy, Component, computed, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from "@angular/forms";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import {
  AsyncActionsModule,
  ButtonModule,
  CalloutModule,
  DialogModule,
  DialogRef,
  DialogService,
  FormFieldModule,
  SelectModule,
  ToastService,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { DesktopPremiumBillingService } from "../premium-billing.service";

export const PremiumBillingDialogResult = Object.freeze({
  Closed: "closed",
  Submitted: "submitted",
} as const);
export type PremiumBillingDialogResult =
  (typeof PremiumBillingDialogResult)[keyof typeof PremiumBillingDialogResult];

const MAX_FEEDBACK_LENGTH = 400;

/** Same reason values the web offboarding survey sends for an individual Premium cancellation. */
const CANCELLATION_REASONS = Object.freeze([
  { value: "missing_features", labelKey: "missingFeatures" },
  { value: "switched_service", labelKey: "movingToAnotherTool" },
  { value: "too_complex", labelKey: "tooDifficultToUse" },
  { value: "unused", labelKey: "notUsingEnough" },
  { value: "too_expensive", labelKey: "switchToFreePlan" },
  { value: "other", labelKey: "other" },
] as const);

/**
 * Destructive confirmation for cancelling the individual Premium subscription. The user must pick a
 * reason before the cancel button is enabled; the subscription stays active until period end.
 */
@Component({
  selector: "app-cancel-premium-subscription-dialog",
  templateUrl: "cancel-premium-subscription-dialog.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AsyncActionsModule,
    ButtonModule,
    CalloutModule,
    DialogModule,
    FormFieldModule,
    I18nPipe,
    ReactiveFormsModule,
    SelectModule,
    TypographyModule,
  ],
})
export class CancelPremiumSubscriptionDialogComponent {
  private readonly billingService = inject(DesktopPremiumBillingService);
  private readonly dialogRef = inject<DialogRef<PremiumBillingDialogResult>>(DialogRef);
  private readonly i18nService = inject(I18nService);
  private readonly logService = inject(LogService);
  private readonly toastService = inject(ToastService);

  protected readonly Result = PremiumBillingDialogResult;
  protected readonly maxFeedbackLength = MAX_FEEDBACK_LENGTH;

  protected readonly reasonOptions = CANCELLATION_REASONS.map((reason) => ({
    value: reason.value,
    label: this.i18nService.t(reason.labelKey),
  }));

  protected readonly formGroup = new FormGroup({
    reason: new FormControl<string | null>(null, Validators.required),
    otherFeedback: new FormControl("", {
      nonNullable: true,
      validators: Validators.maxLength(MAX_FEEDBACK_LENGTH),
    }),
    feedback: new FormControl("", {
      nonNullable: true,
      validators: Validators.maxLength(MAX_FEEDBACK_LENGTH),
    }),
  });

  private readonly reason = toSignal(this.formGroup.controls.reason.valueChanges, {
    initialValue: this.formGroup.controls.reason.value,
  });

  protected readonly isOtherReason = computed(() => this.reason() === "other");
  protected readonly hasReason = computed(() => this.reason() != null);

  protected readonly submit = async (): Promise<void> => {
    this.formGroup.markAllAsTouched();
    const reason = this.formGroup.value.reason;
    if (this.formGroup.invalid || reason == null) {
      return;
    }

    const parts = this.isOtherReason()
      ? [this.formGroup.value.otherFeedback, this.formGroup.value.feedback]
      : [this.formGroup.value.feedback];

    try {
      await this.billingService.cancelSubscription({
        reason,
        feedback: parts.filter(Boolean).join("\n"),
      });
    } catch (error: unknown) {
      this.logService.error("[CancelPremiumSubscriptionDialog] Cancellation failed", error);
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
      message: this.i18nService.t("canceledSubscription"),
    });
    await this.dialogRef.close(PremiumBillingDialogResult.Submitted);
  };

  static open(dialogService: DialogService) {
    return dialogService.open<PremiumBillingDialogResult>(CancelPremiumSubscriptionDialogComponent);
  }
}
