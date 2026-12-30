import { CommonModule } from "@angular/common";
import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from "@angular/core";
import {
  AbstractControl,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
  ValidatorFn,
  Validators,
} from "@angular/forms";

import { BillingApiServiceAbstraction } from "@bitwarden/common/billing/abstractions";
import { ProviderPlanResponse } from "@bitwarden/common/billing/models/response/provider-subscription-response";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import {
  ProviderApiServiceAbstraction,
  ProviderUserType,
  Provider,
  UpdateProviderOrganizationRequest,
  ProviderOrganizationOrganizationDetailsResponse,
} from "@bitwarden/common/provider";
import {
  AsyncActionsModule,
  ButtonModule,
  DIALOG_DATA,
  DialogConfig,
  DialogModule,
  DialogRef,
  DialogService,
  FormFieldModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";
import { BillingNotificationService } from "@bitwarden/web-vault/app/billing/services/billing-notification.service";

type ManageClientSubscriptionDialogParams = {
  organization: ProviderOrganizationOrganizationDetailsResponse;
  provider: Provider;
};

export const ManageClientSubscriptionDialogResultType = Object.freeze({
  Closed: "closed",
  Submitted: "submitted",
} as const);
export type ManageClientSubscriptionDialogResultType =
  (typeof ManageClientSubscriptionDialogResultType)[keyof typeof ManageClientSubscriptionDialogResultType];

export const openManageClientSubscriptionDialog = (
  dialogService: DialogService,
  dialogConfig: DialogConfig<ManageClientSubscriptionDialogParams>,
) =>
  dialogService.open<
    ManageClientSubscriptionDialogResultType,
    ManageClientSubscriptionDialogParams
  >(ManageClientSubscriptionDialogComponent, dialogConfig);

@Component({
  templateUrl: "./manage-client-subscription-dialog.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    I18nPipe,
    DialogModule,
    FormFieldModule,
    ButtonModule,
    AsyncActionsModule,
  ],
})
export class ManageClientSubscriptionDialogComponent implements OnInit {
  private readonly billingApiService = inject(BillingApiServiceAbstraction);
  private readonly providerApiService = inject(ProviderApiServiceAbstraction);
  private readonly dialogRef =
    inject<DialogRef<ManageClientSubscriptionDialogResultType>>(DialogRef);
  private readonly i18nService = inject(I18nService);
  private readonly billingNotificationService = inject(BillingNotificationService);
  protected readonly dialogParams = inject<ManageClientSubscriptionDialogParams>(DIALOG_DATA);

  protected readonly loading = signal(true);
  protected readonly providerPlan = signal<ProviderPlanResponse | undefined>(undefined);
  protected readonly openSeats = signal(0);
  protected readonly purchasedSeats = signal(0);
  protected readonly ResultType = ManageClientSubscriptionDialogResultType;

  protected readonly formGroup = new FormGroup({
    assignedSeats: new FormControl<number>(this.dialogParams.organization.seats ?? 0, {
      nonNullable: true,
      validators: [
        Validators.required,
        Validators.min(this.dialogParams.organization.occupiedSeats ?? 0),
      ],
    }),
  });

  async ngOnInit(): Promise<void> {
    try {
      const response = await this.billingApiService.getProviderSubscription(
        this.dialogParams.provider.id,
      );

      const providerPlan = response.plans.find(
        (plan) => plan.planName === this.dialogParams.organization.plan,
      );
      this.providerPlan.set(providerPlan);

      if (providerPlan == null) {
        return;
      }

      this.openSeats.set(providerPlan.seatMinimum - providerPlan.assignedSeats);
      this.purchasedSeats.set(providerPlan.purchasedSeats);

      this.formGroup.controls.assignedSeats.addValidators(
        this.isServiceUserWithPurchasedSeats
          ? this.createPurchasedSeatsValidator()
          : this.createUnassignedSeatsValidator(),
      );
    } catch (error) {
      this.billingNotificationService.handleError(error);
    } finally {
      this.loading.set(false);
    }
  }

  protected readonly submit = async (): Promise<void> => {
    this.loading.set(true);

    this.formGroup.markAllAsTouched();

    if (this.formGroup.invalid) {
      return;
    }

    try {
      const request = new UpdateProviderOrganizationRequest({
        assignedSeats: this.formGroup.controls.assignedSeats.value,
        name: this.dialogParams.organization.organizationName,
      });

      await this.providerApiService.updateProviderOrganization(
        this.dialogParams.provider.id,
        this.dialogParams.organization.id,
        request,
      );

      this.billingNotificationService.showSuccess(this.i18nService.t("subscriptionUpdated"));

      await this.dialogRef.close(ManageClientSubscriptionDialogResultType.Submitted);
    } catch (error) {
      this.billingNotificationService.handleError(error);
    } finally {
      this.loading.set(false);
    }
  };

  private readonly createPurchasedSeatsValidator =
    (): ValidatorFn =>
    (control: AbstractControl<number | null>): ValidationErrors | null => {
      if (control.value == null) {
        return null;
      }

      if (this.isProviderAdmin) {
        return null;
      }

      const seatAdjustment = control.value - this.organizationSeats;

      if (seatAdjustment <= 0) {
        return null;
      }

      return {
        insufficientPermissions: {
          message: this.i18nService.t("contactYourProviderForAdditionalSeats"),
        },
      };
    };

  private readonly createUnassignedSeatsValidator =
    (): ValidatorFn =>
    (control: AbstractControl<number | null>): ValidationErrors | null => {
      if (control.value == null) {
        return null;
      }

      if (this.isProviderAdmin) {
        return null;
      }

      const seatAdjustment = control.value - this.organizationSeats;

      if (seatAdjustment <= this.openSeats()) {
        return null;
      }

      const unassignedSeatsAvailableMessage = this.i18nService.t(
        "unassignedSeatsAvailable",
        this.openSeats(),
      );

      const contactYourProviderMessage = this.i18nService.t(
        "contactYourProviderForAdditionalSeats",
      );

      return {
        insufficientPermissions: {
          message: `${unassignedSeatsAvailableMessage} ${contactYourProviderMessage}`,
        },
      };
    };

  get unassignedSeats(): number {
    const seatDifference = this.formGroup.controls.assignedSeats.value - this.organizationSeats;

    const unassignedSeats = this.openSeats() - seatDifference;

    return unassignedSeats >= 0 ? unassignedSeats : 0;
  }

  get additionalSeatsPurchased(): number {
    const seatDifference = this.formGroup.controls.assignedSeats.value - this.organizationSeats;

    if (this.purchasedSeats() > 0) {
      return seatDifference;
    }

    return seatDifference - this.openSeats();
  }

  get purchasedSeatsRemoved(): number {
    const seatDifference = this.organizationSeats - this.formGroup.controls.assignedSeats.value;

    if (this.purchasedSeats() >= seatDifference) {
      return seatDifference;
    }

    return this.purchasedSeats();
  }

  private get organizationSeats(): number {
    return this.dialogParams.organization.seats ?? 0;
  }

  get isProviderAdmin(): boolean {
    return this.dialogParams.provider.type === ProviderUserType.ProviderAdmin;
  }

  get isServiceUserWithPurchasedSeats(): boolean {
    const providerPlan = this.providerPlan();
    return !this.isProviderAdmin && providerPlan != null && providerPlan.purchasedSeats > 0;
  }

  get purchasingSeats(): boolean {
    return this.additionalSeatsPurchased > 0;
  }

  get sellingSeats(): boolean {
    return this.purchasedSeats() > 0 && this.additionalSeatsPurchased < 0;
  }
}
