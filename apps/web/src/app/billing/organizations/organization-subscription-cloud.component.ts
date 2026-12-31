import { DatePipe } from "@angular/common";
import { ChangeDetectionStrategy, Component, computed, inject, resource } from "@angular/core";
import { takeUntilDestroyed, toObservable, toSignal } from "@angular/core/rxjs-interop";
import { ActivatedRoute, Router, RouterModule } from "@angular/router";
import { BehaviorSubject, filter, firstValueFrom, lastValueFrom, map, switchMap, take } from "rxjs";

import { GearIcon } from "@bitwarden/assets/svg";
import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { OrganizationApiServiceAbstraction } from "@bitwarden/common/admin-console/abstractions/organization/organization-api.service.abstraction";
import { PlanType, ProductTierType } from "@bitwarden/common/billing/enums";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { ValidationService } from "@bitwarden/common/platform/abstractions/validation.service";
import { OrganizationId } from "@bitwarden/common/types/guid";
import {
  AsyncActionsModule,
  ButtonModule,
  ContainerComponent,
  DialogService,
  FormControlModule,
  ProgressBarComponent,
  SpinnerComponent,
  TableModule,
  ToastService,
  TypographyModule,
  CalloutComponent,
  SvgComponent,
} from "@bitwarden/components";
import { DiscountTypes, getAmount } from "@bitwarden/pricing";
import {
  ErrorCardComponent,
  SubscriptionCardAction,
  SubscriptionCardActions,
  SubscriptionCardComponent,
} from "@bitwarden/subscription";
import { I18nPipe } from "@bitwarden/ui-common";

import { HeaderModule } from "../../layouts/header/header.module";
import { OrganizationBillingClient } from "../clients";
import {
  AdjustStorageDialogComponent,
  AdjustStorageDialogResultType,
} from "../shared/adjust-storage-dialog/adjust-storage-dialog.component";
import {
  OffboardingSurveyDialogResultType,
  openOffboardingSurvey,
} from "../shared/offboarding-survey.component";
import { SubscriptionChangesBlockedCalloutComponent } from "../shared/subscription-changes-blocked-callout/subscription-changes-blocked-callout.component";

import { AdjustSubscriptionComponent } from "./adjust-subscription.component";
import { BillingSyncApiKeyComponent } from "./billing-sync-api-key.component";
import { ChangePlanDialogResultType, openChangePlanDialog } from "./change-plan-dialog.component";
import {
  ChurnMitigationOfferDialogComponent,
  ChurnMitigationOfferDialogResultType,
} from "./churn-mitigation-offer-dialog.component";
import { DownloadLicenceDialogComponent } from "./download-license.component";
import { OrganizationSubscriptionDataService } from "./organization-subscription-data.service";
import {
  PrivilegedControlsAdjustSubscriptionComponent,
  PrivilegedControlsSubscriptionOptions,
} from "./privileged-controls-adjust-subscription.component";
import { PrivilegedControlsPurchaseComponent } from "./privileged-controls-purchase.component";
import { resolveOrgSubscriptionAccess } from "./resolve-org-subscription-access";
import {
  openRestartSubscriptionDialog,
  RestartSubscriptionDialogResultType,
} from "./restart-subscription-dialog.component";
import {
  SecretsManagerAdjustSubscriptionComponent,
  SecretsManagerSubscriptionOptions,
} from "./sm-adjust-subscription.component";
import { SecretsManagerSubscribeStandaloneComponent } from "./sm-subscribe-standalone.component";
import { OrganizationScheduledPriceIncreaseWarningComponent } from "./warnings/components";

const FAMILIES_OR_STARTER_PLANS: PlanType[] = [
  PlanType.FamiliesAnnually,
  PlanType.FamiliesAnnually2025,
  PlanType.FamiliesAnnually2019,
  PlanType.TeamsStarter2023,
  PlanType.TeamsStarter,
];

const ENDED_STATUSES: (string | undefined)[] = ["canceled", "incomplete_expired"];

const QUERY_PARAM_UPGRADE = "upgrade";
const QUERY_PARAM_PRODUCT_TIER = "productTierType";

/** Maps a subscription status to its i18n key for the resold-org status table. */
const SubscriptionStatusLabels: Record<string, string> = {
  trialing: "trial",
  active: "active",
  past_due: "pastDue",
  unpaid: "unpaid",
  canceled: "canceled",
};

@Component({
  selector: "app-organization-subscription-cloud",
  templateUrl: "./organization-subscription-cloud.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterModule,
    AsyncActionsModule,
    ButtonModule,
    ContainerComponent,
    FormControlModule,
    ProgressBarComponent,
    SpinnerComponent,
    TableModule,
    TypographyModule,
    I18nPipe,
    HeaderModule,
    SubscriptionCardComponent,
    OrganizationScheduledPriceIncreaseWarningComponent,
    AdjustSubscriptionComponent,
    SecretsManagerSubscribeStandaloneComponent,
    SecretsManagerAdjustSubscriptionComponent,
    PrivilegedControlsPurchaseComponent,
    PrivilegedControlsAdjustSubscriptionComponent,
    ErrorCardComponent,
    CalloutComponent,
    SubscriptionChangesBlockedCalloutComponent,
    DatePipe,
    SvgComponent,
  ],
})
export class OrganizationSubscriptionCloudComponent {
  private readonly data = inject(OrganizationSubscriptionDataService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly platformUtilsService = inject(PlatformUtilsService);
  private readonly i18nService = inject(I18nService);
  private readonly dialogService = inject(DialogService);
  private readonly toastService = inject(ToastService);
  private readonly logService = inject(LogService);
  private readonly validationService = inject(ValidationService);
  private readonly apiService = inject(ApiService);
  private readonly organizationApiService = inject(OrganizationApiServiceAbstraction);
  private readonly organizationBillingClient = inject(OrganizationBillingClient);
  private readonly configService = inject(ConfigService);

  // Re-fires the subscription data streams after a mutation (reinstate, cancel, storage, etc.).
  // Seeded so the streams load once on init, then reload each time refreshAll() emits.
  private readonly refresh$ = new BehaviorSubject<void>(undefined);
  readonly organizationId: string = this.route.snapshot.params.organizationId;
  protected readonly typedOrganizationId = this.organizationId as OrganizationId;
  readonly gearIcon = GearIcon;

  constructor() {
    this.openChangePlanIfUpgradeRequested();
  }

  readonly organization = toSignal(
    this.refresh$.pipe(switchMap(() => this.data.organization$(this.organizationId))),
  );

  /**
   * Loads the organization subscription
   */
  readonly organizationSubscriptionResource = resource({
    params: () => this.organizationId,
    loader: ({ params: organizationId }) =>
      firstValueFrom(this.data.organizationSubscription$(organizationId)),
  });

  /**
   * The organization subscription if it has been loaded, or null otherwise.
   */
  readonly organizationSubscription = computed(() =>
    this.organizationSubscriptionResource.hasValue()
      ? this.organizationSubscriptionResource.value()
      : null,
  );

  // Stream form for the upgrade deep-link flow, which must await the load before opening the dialog.
  private readonly organizationSubscription$ = toObservable(this.organizationSubscription);

  /**
   * Observable for the presence of a billing sync token for the organization.
   * @summary Provides a reactive stream indicating whether the organization has a billing sync token.
   * @returns A reactive stream that emits a boolean value indicating the presence of a billing sync token.
   */
  readonly hasBillingSyncToken = toSignal(
    this.refresh$.pipe(switchMap(() => this.data.hasBillingSyncToken$(this.organizationId))),
  );

  /**
   * The number of seats remaining for a resold organization (one under a reseller provider).
   * @summary Provides a reactive value for the remaining seats of a resold organization.
   * @returns The number of seats remaining, or null when the organization is not resold.
   */
  readonly resoldOrganizationSeatsRemaining = toSignal(
    this.refresh$.pipe(
      switchMap(() => this.data.resoldOrganizationSeatsRemaining$(this.organizationId)),
    ),
  );

  /**
   * Whether the user is in the FedRAMP (Gov) environment. There the subscription record is not
   * fetched and the self-hosting section is hidden; resold organizations still see their seats.
   */
  readonly govMode = toSignal(this.data.govMode$);

  /**
   * Returns a subscription preview for the given organization.
   * @returns A resource that resolves to the subscription preview for the given organization.
   * @summary Provides a reactive resource for the subscription preview of the organization.
   */
  readonly subscriptionPreview = resource({
    // Keyed on the id, not the object: organizations$ emits a new instance on every sync.
    params: () =>
      this.showSubscription() && !this.isFreeOrg() ? this.organization()?.id : undefined,
    loader: async ({ params: organizationId }) => {
      return organizationId ? await this.data.getSubscriptionPreview(organizationId) : null;
    },
  });

  private readonly billingSubscription = computed(
    () => this.organizationSubscription()?.subscription ?? null,
  );

  // Only read for the sm-standalone discount check.
  protected readonly customerDiscount = computed(
    () => this.organizationSubscription()?.customerDiscount ?? null,
  );

  /**
   * True when the subscription has a schedule that was not made by our application code, so changes
   * must go through support. Self-serve controls stay visible but are disabled; Cancel is not.
   */
  readonly subscriptionChangesBlocked = computed(
    () => this.organizationSubscription()?.subscriptionChangesBlocked ?? false,
  );

  /**
   * Computes the pending annual upgrade for the organization, if any.
   * @summary if a pending annual upgrade exists, it will be returned; otherwise, null is returned.
   * @returns The pending annual upgrade object, or null if none exists.
   */
  readonly pendingAnnualUpgrade = computed(() => {
    const sub = this.organizationSubscription();
    return sub?.pendingAnnualUpgrade;
  });

  /**
   * Computes the access rights for the organization subscription.
   * @summary Provides a reactive computation for the access rights of the organization subscription.
   * @returns The access rights object, or null if the organization is not available.
   */
  readonly access = computed(() => {
    const org = this.organization();
    return org ? resolveOrgSubscriptionAccess(org) : null;
  });

  readonly canEditSubscription = computed(() => this.access()?.canEditSubscription ?? false);
  readonly showSubscription = computed(() => this.access()?.showSubscription ?? false);
  readonly showSubscriptionStatus = computed(() => this.access()?.showSubscriptionStatus ?? false);
  readonly isFreeOrg = computed(() => this.access()?.isFreeOrg ?? false);

  readonly cardTitle = computed(() => {
    const plan = this.organizationSubscription()?.plan;
    if (plan == null) {
      return null;
    }
    const cadence = this.i18nService.t(plan.isAnnual ? "annualLower" : "monthlyLower");
    return this.i18nService.t(
      "organizationSubscriptionCardTitle",
      this.i18nService.t(plan.nameLocalizationKey),
      cadence,
    );
  });

  /**
   * Determines if the current subscription is a sponsored subscription.
   * @summary Provides a reactive computation for the sponsored subscription status.
   * @returns True if any subscription items contained in the current subscription are sponsored, false otherwise.
   */
  readonly isSponsoredSubscription = computed(
    () => this.billingSubscription()?.items.some((item) => item.sponsoredSubscriptionItem) ?? false,
  );

  /** Plan name for the resold-org status table. */
  readonly statusPlanName = computed(() => this.organizationSubscription()?.plan?.name ?? null);

  /** Localized status for the resold-org status table; hidden when unmapped or absent. */
  readonly statusLabel = computed(() => {
    const subscription = this.organizationSubscription()?.subscription;
    if (subscription == null) {
      return null;
    }
    // A pending cancellation is canceled-at-period-end or a cancelled-but-active subscription.
    const pendingCancellation =
      subscription.cancelAtEndDate ||
      (subscription.status === "active" && subscription.cancelledDate != null);
    const key = pendingCancellation
      ? "pendingCancellation"
      : SubscriptionStatusLabels[subscription.status];
    return key ? this.i18nService.t(key) : null;
  });

  /** Next charge date for the resold-org status table. */
  readonly nextChargeDate = computed(
    () => this.organizationSubscription()?.subscription?.periodEndDate ?? null,
  );

  readonly canAdjustSeats = computed(
    () => this.organizationSubscription()?.plan?.PasswordManager.hasAdditionalSeatsOption ?? false,
  );

  /**
   * Determines if the "Change Plan" button should be shown.
   * @returns True if the change plan button should be displayed, false otherwise.
   */
  readonly showChangePlanButton = computed(() => {
    const orgSubscription = this.organizationSubscription();
    if (orgSubscription == null || orgSubscription.plan == null) {
      return false;
    }
    const isCanceled = orgSubscription.subscription?.cancelled;
    const canChangePlan =
      orgSubscription.plan.productTier !== ProductTierType.Enterprise && !isCanceled;

    const isFreePlanCancelled =
      isCanceled && orgSubscription.plan.productTier === ProductTierType.Free;

    return canChangePlan || isFreePlanCancelled;
  });

  /**
   * Determines if the "Secrets Manager Subscribe" section should be shown.
   * @returns True if the section should be displayed, false otherwise.
   */
  readonly showSecretsManagerSubscribe = computed(() => {
    const org = this.organization();
    const sub = this.organizationSubscription();
    if (org == null || sub == null || sub.plan == null) {
      return false;
    }
    const hasAProvider = org.hasProvider;
    const isSubscribedToSecretsManager = org.useSecretsManager;
    const secretManagerSubscriptionInformation = sub.plan.SecretsManager;
    return (
      !hasAProvider &&
      secretManagerSubscriptionInformation != null &&
      !isSubscribedToSecretsManager &&
      !this.isSubscriptionCanceledOrPendingCancellation()
    );
  });

  private readonly pamBillingSupportEnabled = toSignal(
    this.configService.getFeatureFlag$(FeatureFlag.PamBillingSupport),
    { initialValue: false },
  );

  /** Privileged Controls itself; without it the product is reachable nowhere, so no Contact sales call to action. */
  private readonly pamEnabled = toSignal(this.configService.getFeatureFlag$(FeatureFlag.Pam), {
    initialValue: false,
  });

  /**
   * Determines if the "Privileged Controls purchase" section should be shown.
   * @returns True if the section should be displayed, false otherwise.
   */
  readonly showPrivilegedControlsPurchase = computed(() => {
    const org = this.organization();
    const subscription = this.organizationSubscription();
    const plan = subscription?.plan;
    if (org == null || subscription == null || plan == null) {
      return false;
    }
    return (
      !org.hasProvider &&
      this.pamBillingSupportEnabled() &&
      this.pamEnabled() &&
      !subscription.usePam &&
      plan.productTier === ProductTierType.Enterprise &&
      plan.PrivilegedControls != null &&
      !this.isSubscriptionCanceledOrPendingCancellation()
    );
  });

  /**
   * Determines if the "Adjust Secrets Manager" section should be shown.
   * @returns True if the section should be displayed, false otherwise.
   */
  readonly showAdjustSecretsManager = computed(() => {
    const org = this.organization();
    const sub = this.organizationSubscription();
    if (org == null || sub == null) {
      return false;
    }
    const isSubscribedToSecretsManager = org.useSecretsManager;
    const hasAdditionalSeatsOption = sub.plan?.SecretsManager?.hasAdditionalSeatsOption;
    return (
      isSubscribedToSecretsManager &&
      hasAdditionalSeatsOption &&
      !this.isSubscriptionCanceledOrPendingCancellation()
    );
  });

  /** Self-serve Privileged Controls: seat and limit adjustment, shown only while PAM billing support is on. */
  readonly showAdjustPrivilegedControls = computed(() => {
    const org = this.organization();
    const sub = this.organizationSubscription();
    if (!this.pamBillingSupportEnabled() || org == null || sub == null) {
      return false;
    }
    return (
      org.usePam &&
      !org.hasProvider &&
      this.privilegedControlsOptions() != null &&
      sub.isOnPamSalesInitiatedTrial !== true &&
      !this.isSubscriptionCanceledOrPendingCancellation()
    );
  });

  /**
   * With PAM billing support off, Privileged Controls is sold only through sales: an organization that has it
   * sees a "Contact sales" call to action with its seats in use out of its total seats, the same for a
   * sales-initiated trial and a paid organization. Unlike the self-serve sections, this block is read-only, so
   * it stays visible on a cancelled or pending-cancellation subscription and the organization can still reach
   * sales.
   * Provider-managed organizations are excluded, as is everyone while the Privileged Controls flag itself is off.
   */
  readonly showPrivilegedControlsContactSalesToChange = computed(() => {
    const org = this.organization();
    if (!this.pamEnabled() || this.pamBillingSupportEnabled() || org == null) {
      return false;
    }
    return org.usePam && !org.hasProvider;
  });

  /**
   * With the PamBillingSupport flag off, Privileged Controls is sold only through sales: an Enterprise
   * organization without it sees a "Contact sales" call to action. The plan's Privileged Controls features are
   * not sent while the flag is off, so this keys off the Enterprise tier. Excluded: provider-managed
   * organizations, a sales-initiated trial, a cancelled or pending-cancellation subscription, and everyone while
   * the Privileged Controls flag itself is off.
   */
  readonly showPrivilegedControlsContactSalesToAdd = computed(() => {
    const org = this.organization();
    const sub = this.organizationSubscription();
    if (!this.pamEnabled() || this.pamBillingSupportEnabled() || org == null || sub == null) {
      return false;
    }
    return (
      !org.hasProvider &&
      !org.usePam &&
      sub.plan?.productTier === ProductTierType.Enterprise &&
      sub.isOnPamSalesInitiatedTrial !== true &&
      !this.isSubscriptionCanceledOrPendingCancellation()
    );
  });

  /**
   * Determines if the password manager seats can be adjusted.
   * @returns True if the password manager seats can be adjusted, false otherwise.
   */
  readonly canAdjustPasswordManagerSeats = computed(() => {
    const discount = this.customerDiscount();
    return (
      this.canAdjustSeats() &&
      !this.isSubscriptionCanceledOrPendingCancellation() &&
      // sm-standalone is the only discount we look for from legacy component
      (discount == null || discount.id !== "sm-standalone")
    );
  });

  /**
   * Determines if the "Storage" section should be shown.
   * @returns True if the section should be displayed, false otherwise.
   */
  readonly showStorage = computed(() => {
    const discount = this.customerDiscount();
    // sm-standalone is the only discount we look for from legacy component
    return discount == null || discount.id !== "sm-standalone";
  });

  /**
   * Determines if the subscription is cancelled or pending cancellation.
   * @returns True if the subscription is cancelled or pending cancellation, false otherwise.
   */
  readonly isSubscriptionCanceledOrPendingCancellation = computed(() => {
    const billing = this.billingSubscription();
    // Free organizations have no billing subscription, so nothing is cancelled.
    if (billing == null) {
      return false;
    }
    const isPendingCancellation =
      billing.cancelAtEndDate || (billing.status === "active" && billing.cancelledDate != null);
    return billing.cancelled || isPendingCancellation;
  });

  /**
   * Determines the billing interval for the subscription.
   * @returns The billing interval, either "month" or "year".
   */
  readonly billingInterval = computed(() => {
    const plan = this.organizationSubscription()?.plan;
    return plan?.isAnnual ? "year" : "month";
  });

  /**
   * Determines the price per GB of additional storage for the subscription.
   * @returns The price per GB of additional storage, or 0 if not applicable.
   */
  readonly storageGbPrice = computed(
    () => this.organizationSubscription()?.plan?.PasswordManager.additionalStoragePricePerGb ?? 0,
  );

  /**
   * Determines the price per seat for the subscription.
   * @returns The price per seat, or 0 if not applicable.
   */
  readonly seatPrice = computed(() => {
    const price = this.organizationSubscription()?.plan?.PasswordManager.seatPrice;
    return price == null ? 0 : this.discountPrice(price);
  });

  /**
   * Retrieves the number of seats for the subscription.
   * @returns The number of seats, or undefined if not applicable.
   */
  readonly seats = computed(() => this.organizationSubscription()?.seats);

  /**
   * Retrieves the maximum number of autoscale seats for the subscription.
   * @returns The maximum number of autoscale seats, or undefined if not applicable.
   */
  readonly maxAutoscaleSeats = computed(() => this.organizationSubscription()?.maxAutoscaleSeats);

  /**
   * Retrieves the maximum storage in GB for the subscription.
   * @returns The maximum storage in GB, or undefined if not applicable.
   */
  readonly maxStorageGb = computed(() => this.organizationSubscription()?.maxStorageGb ?? 0);

  /**
   * Retrieves the name of the storage for the subscription.
   * @returns The storage name, or "0 MB" if not applicable.
   */
  readonly storageName = computed(() => this.organizationSubscription()?.storageName ?? "0 MB");

  /**
   * Calculates the storage usage percentage for the subscription.
   * @returns The storage usage percentage, or 0 if not applicable.
   */
  readonly storagePercentage = computed(() => {
    const sub = this.organizationSubscription();
    return sub?.maxStorageGb ? +(100 * (sub.storageGb / sub.maxStorageGb)).toFixed(2) : 0;
  });

  /**
   * Retrieves the Secrets Manager subscription options for the organization.
   * @returns The Secrets Manager subscription options, or null if not applicable.
   */
  readonly smOptions = computed<SecretsManagerSubscriptionOptions | null>(() => {
    const sub = this.organizationSubscription();
    if (sub == null || sub.plan == null) {
      return null;
    }
    return {
      seatCount: sub.smSeats ?? 0,
      maxAutoscaleSeats: sub.maxAutoscaleSmSeats,
      seatPrice: sub.plan.SecretsManager.seatPrice,
      maxAutoscaleServiceAccounts: sub.maxAutoscaleSmServiceAccounts,
      additionalServiceAccounts: Math.max(
        0,
        (sub.smServiceAccounts ?? 0) -
          sub.plan.SecretsManager.baseServiceAccount -
          (sub.smServiceAccountsGrace ?? 0),
      ),
      interval: sub.plan.isAnnual ? "year" : "month",
      additionalServiceAccountPrice: sub.plan.SecretsManager.additionalPricePerServiceAccount,
      baseServiceAccountCount: sub.plan.SecretsManager.baseServiceAccount,
      graceServiceAccounts: sub.smServiceAccountsGrace ?? 0,
    };
  });

  readonly privilegedControlsOptions = computed<PrivilegedControlsSubscriptionOptions | null>(
    () => {
      const sub = this.organizationSubscription();
      const plan = sub?.plan;
      const privilegedControls = plan?.PrivilegedControls;
      if (sub == null || plan == null || privilegedControls == null || sub.pamSeats == null) {
        return null;
      }
      return {
        seatCount: sub.pamSeats,
        maxAutoscaleSeats: sub.maxAutoscalePamSeats,
        passwordManagerSeats: sub.seats,
        passwordManagerMaxAutoscaleSeats: sub.maxAutoscaleSeats ?? undefined,
        seatPrice: privilegedControls.seatPrice,
        interval: plan.isAnnual ? "year" : "month",
      };
    },
  );

  /**
   * Retrieves the description of the subscription for display purposes.
   * @returns The subscription description, or an empty string if not applicable.
   */
  readonly subscriptionDesc = computed(() => {
    const sub = this.organizationSubscription();
    const org = this.organization();
    if (sub == null) {
      return "";
    }
    if (sub.planType === PlanType.Free) {
      return this.i18nService.t("subscriptionFreePlan", sub.seats.toString());
    }
    if (FAMILIES_OR_STARTER_PLANS.includes(sub.planType)) {
      return this.isSponsoredSubscription()
        ? this.i18nService.t("subscriptionSponsoredFamiliesPlan", sub.seats.toString())
        : this.i18nService.t("subscriptionUpgrade", sub.seats.toString());
    }
    if (sub.maxAutoscaleSeats === sub.seats && sub.seats != null) {
      return this.i18nService.t("subscriptionSeatMaxReached", sub.seats.toString());
    }
    if (org?.productTierType === ProductTierType.TeamsStarter) {
      return this.i18nService.t("subscriptionUserSeatsWithoutAdditionalSeatsOption", 10);
    }
    const key = sub.plan?.isAnnual
      ? "annualSubscriptionUserSeatsMessage"
      : "monthlySubscriptionUserSeatsMessage";
    if (sub.maxAutoscaleSeats == null) {
      return this.i18nService.t(key);
    }
    return this.i18nService.t(key, sub.maxAutoscaleSeats.toString());
  });

  /**
   * Handles actions triggered from the subscription card.
   * @param action The action to handle.
   */
  handleCardAction(action: SubscriptionCardAction) {
    switch (action) {
      case SubscriptionCardActions.ReinstateSubscription:
        void this.reinstate();
        return;
      case SubscriptionCardActions.UpgradePlan:
        void this.changePlan();
        return;
      case SubscriptionCardActions.Resubscribe:
        void this.resubscribe();
        return;
      case SubscriptionCardActions.ManageInvoices:
        void this.router.navigate(["../history"], { relativeTo: this.route });
        return;
      case SubscriptionCardActions.UpdatePayment:
        void this.router.navigate(["../payment-details"], { relativeTo: this.route });
        return;
      case SubscriptionCardActions.ContactSupport:
        this.platformUtilsService.launchUri("https://bitwarden.com/contact/");
        return;
    }
  }

  /**
   * Initiates the dialog to change the subscription plan for the organization.
   * @param preSelectedProductTier Optional pre-selected product tier for the change plan dialog.
   */
  readonly changePlan = async (preSelectedProductTier?: ProductTierType) => {
    const sub = this.organizationSubscription();
    const org = this.organization();
    if (sub == null || org == null) {
      return;
    }
    const reference = openChangePlanDialog(this.dialogService, {
      data: {
        organizationId: this.organizationId,
        subscription: sub,
        productTierType: preSelectedProductTier ?? org.productTierType,
      },
    });
    const result = await lastValueFrom(reference.closed);
    if (result === ChangePlanDialogResultType.Closed) {
      return;
    }
    this.refreshAll();
  };

  /**
   * Restarts an ended subscription through the restart dialog, and otherwise opens the change
   * plan dialog.
   * @param preSelectedProductTier Optional pre-selected product tier for the change plan dialog.
   * Ignored for an ended subscription, which always restarts on its own plan.
   */
  readonly resubscribe = async (preSelectedProductTier?: ProductTierType): Promise<void> => {
    const subscription = this.organizationSubscription();
    const status = subscription?.subscription?.status;
    if (subscription != null && ENDED_STATUSES.includes(status)) {
      const reference = openRestartSubscriptionDialog(this.dialogService, {
        data: { organizationId: this.organizationId, subscription },
      });
      const result = await lastValueFrom(reference.closed);
      if (result === RestartSubscriptionDialogResultType.Submitted) {
        this.refreshAll();
      }
      return;
    }
    await this.changePlan(preSelectedProductTier);
  };

  readonly reinstate = async () => {
    if (this.subscriptionPreview.isLoading()) {
      return;
    }
    const confirmed = await this.dialogService.openSimpleDialog({
      title: { key: "keepSubscription" },
      content: { key: "undoCancellationRequestConfirmation" },
      type: "info",
      acceptButtonText: { key: "keepAndReactivate" },
      cancelButtonText: { key: "cancel" },
    });
    if (!confirmed) {
      return;
    }
    try {
      await this.organizationApiService.reinstate(this.organizationId);
      this.toastService.showToast({
        variant: "success",
        title: undefined,
        message: this.i18nService.t("subscriptionIsNowActive"),
      });
      this.refreshAll();
    } catch (e) {
      this.logService.error(e);
      this.validationService.showError(e);
    }
  };

  /**
   * Initiates the dialog to cancel the subscription for the organization.
   */
  readonly cancelSubscription = async () => {
    const sub = this.organizationSubscription();
    if (sub == null || sub.plan == null) {
      return;
    }
    const billing = this.billingSubscription();
    const offer = await this.organizationBillingClient.getChurnOffer(
      this.organizationId as OrganizationId,
    );

    if (offer != null) {
      const churnDialogRef = ChurnMitigationOfferDialogComponent.open(this.dialogService, {
        data: {
          organizationId: this.organizationId as OrganizationId,
          offer,
          accessEndDate: billing?.periodEndDate ?? null,
          planName: sub.plan.name,
          nextChargeDate: billing?.periodEndDate ?? null,
          isAnnual: sub.plan.isAnnual,
        },
      });

      const churnResult = await lastValueFrom(churnDialogRef.closed);

      if (churnResult === ChurnMitigationOfferDialogResultType.Accepted) {
        this.refreshAll();
        return;
      }

      if (churnResult !== ChurnMitigationOfferDialogResultType.Declined) {
        return;
      }
    }

    const reference = openOffboardingSurvey(this.dialogService, {
      data: {
        type: "Organization",
        id: this.organizationId,
        plan: sub.plan.type,
        productTier: sub.plan.productTier,
      },
    });

    const result = await lastValueFrom(reference.closed);
    if (result === OffboardingSurveyDialogResultType.Closed) {
      return;
    }
    this.refreshAll();
  };

  /**
   * Initiates the dialog to adjust the storage for the organization.
   * @param add Indicates whether to add or remove storage.
   */
  readonly adjustStorage = (add: boolean) => {
    return async () => {
      const dialogRef = AdjustStorageDialogComponent.open(this.dialogService, {
        data: {
          price: this.storageGbPrice(),
          cadence: this.billingInterval(),
          type: add ? "Add" : "Remove",
          organizationId: this.organizationId,
        },
      });

      const result = await lastValueFrom(dialogRef.closed);
      if (result === AdjustStorageDialogResultType.Submitted) {
        this.refreshAll();
      }
    };
  };

  /**
   * Initiates the dialog to remove the sponsorship for the organization.
   */
  readonly removeSponsorship = async () => {
    const confirmed = await this.dialogService.openSimpleDialog({
      title: { key: "removeSponsorship" },
      content: { key: "removeSponsorshipConfirmation" },
      acceptButtonText: { key: "remove" },
      type: "warning",
    });
    if (!confirmed) {
      return;
    }
    await this.apiService.deleteRemoveSponsorship(this.organizationId);
    this.toastService.showToast({
      variant: "success",
      title: undefined,
      message: this.i18nService.t("removeSponsorshipSuccess"),
    });
    this.refreshAll();
  };

  /**
   * Initiates the dialog to download the license for the organization.
   */
  async downloadLicense() {
    DownloadLicenceDialogComponent.open(this.dialogService, {
      data: { organizationId: this.organizationId },
    });
  }

  /**
   * Initiates the dialog to manage the billing sync for the organization.
   */
  async manageBillingSync() {
    const dialogRef = BillingSyncApiKeyComponent.open(this.dialogService, {
      organizationId: this.organizationId,
      hasBillingToken: this.hasBillingSyncToken() ?? false,
    });
    await firstValueFrom(dialogRef.closed);
    this.refreshAll();
  }

  subscriptionAdjusted() {
    this.refreshAll();
  }

  /**
   * Opens the change plan dialog, or the restart dialog for an ended subscription, if the upgrade
   * query parameter is present.
   */
  private openChangePlanIfUpgradeRequested() {
    this.route.queryParamMap
      .pipe(
        filter((params) => params.get(QUERY_PARAM_UPGRADE) != null),
        switchMap((params) =>
          this.organizationSubscription$.pipe(
            filter((subscription) => subscription != null),
            take(1),
            map(() => this.toProductTier(params.get(QUERY_PARAM_PRODUCT_TIER))),
          ),
        ),
        take(1),
        takeUntilDestroyed(),
      )
      .subscribe((preSelectedProductTier) => void this.resubscribe(preSelectedProductTier));
  }

  private toProductTier(value: string | null): ProductTierType | undefined {
    // Guard "" too: Number("") === 0 === ProductTierType.Free, which would pre-seed Free
    if (value == null || value === "") {
      return undefined;
    }
    const productTier = Number(value);
    return Object.values(ProductTierType).includes(productTier as ProductTierType)
      ? (productTier as ProductTierType)
      : undefined;
  }

  private discountPrice(price: number): number {
    const discount = this.customerDiscount();
    if (discount?.percentOff == null) {
      return price;
    }
    return price - getAmount({ type: DiscountTypes.PercentOff, value: discount.percentOff }, price);
  }

  protected refreshAll() {
    this.refresh$.next();
    this.subscriptionPreview.reload();
    this.organizationSubscriptionResource.reload();
  }
}
