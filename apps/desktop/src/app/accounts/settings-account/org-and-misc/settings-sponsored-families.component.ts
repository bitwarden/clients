import { CurrencyPipe, formatDate } from "@angular/common";
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  untracked,
} from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import {
  AbstractControl,
  AsyncValidatorFn,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from "@angular/forms";
import { firstValueFrom, map, of, switchMap } from "rxjs";

import { FreeFamiliesPolicyService } from "@bitwarden/angular/billing/sponsored-families/free-families-policy.service";
import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { PolicyType } from "@bitwarden/common/admin-console/enums";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { OrganizationSponsorshipApiServiceAbstraction } from "@bitwarden/common/billing/abstractions/organizations/organization-sponsorship-api.service.abstraction";
import { SubscriptionPricingServiceAbstraction } from "@bitwarden/common/billing/abstractions/subscription-pricing.service.abstraction";
import { PlanSponsorshipType } from "@bitwarden/common/billing/enums";
import { PersonalSubscriptionPricingTierIds } from "@bitwarden/common/billing/types/subscription-pricing-tier";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { ValidationService } from "@bitwarden/common/platform/abstractions/validation.service";
import { SyncService } from "@bitwarden/common/platform/sync";
import {
  AsyncActionsModule,
  BadgeComponent,
  ButtonModule,
  DialogService,
  FormFieldModule,
  IconButtonModule,
  MenuModule,
  SegmentedCardComponent,
  SelectModule,
  ToastService,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { DesktopPremiumBillingService } from "../premium-billing/premium-billing.service";

export const SponsorshipStatus = Object.freeze({
  RevokeWhenExpired: "revokeWhenExpired",
  RequestRemoved: "requestRemoved",
  Active: "active",
  Sent: "sent",
  Requested: "requested",
} as const);
export type SponsorshipStatus = (typeof SponsorshipStatus)[keyof typeof SponsorshipStatus];

/**
 * Same precedence as the web vault's sponsoring org row:
 * pending deletion, then active, then sent (cloud, or self-hosted after a sync), then requested.
 */
export function sponsorshipStatus(org: Organization, selfHosted: boolean): SponsorshipStatus {
  if (org.familySponsorshipToDelete) {
    return org.familySponsorshipValidUntil
      ? SponsorshipStatus.RevokeWhenExpired
      : SponsorshipStatus.RequestRemoved;
  }
  if (org.familySponsorshipValidUntil) {
    return SponsorshipStatus.Active;
  }
  if (!selfHosted || org.familySponsorshipLastSyncDate) {
    return SponsorshipStatus.Sent;
  }
  return SponsorshipStatus.Requested;
}

type SponsorshipRow = Readonly<{
  organization: Organization;
  statusText: string;
  pendingDeletion: boolean;
  canResend: boolean;
}>;

/**
 * Free Families sponsorships offered by the user's enterprise organizations: redeem an offer
 * for a personal email, resend a pending offer, and remove a sponsorship.
 */
@Component({
  selector: "app-settings-org-and-misc-sponsored-families",
  templateUrl: "settings-sponsored-families.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [CurrencyPipe],
  imports: [
    AsyncActionsModule,
    BadgeComponent,
    ButtonModule,
    FormFieldModule,
    I18nPipe,
    IconButtonModule,
    MenuModule,
    ReactiveFormsModule,
    SegmentedCardComponent,
    SelectModule,
    TypographyModule,
  ],
})
export class SettingsSponsoredFamiliesComponent {
  private readonly apiService = inject(ApiService);
  private readonly accountService = inject(AccountService);
  private readonly organizationService = inject(OrganizationService);
  private readonly policyService = inject(PolicyService);
  private readonly freeFamiliesPolicyService = inject(FreeFamiliesPolicyService);
  private readonly organizationSponsorshipApiService = inject(
    OrganizationSponsorshipApiServiceAbstraction,
  );
  private readonly subscriptionPricingService = inject(SubscriptionPricingServiceAbstraction);
  private readonly i18nService = inject(I18nService);
  private readonly logService = inject(LogService);
  private readonly billingService = inject(DesktopPremiumBillingService);
  private readonly validationService = inject(ValidationService);
  private readonly syncService = inject(SyncService);
  private readonly dialogService = inject(DialogService);
  private readonly toastService = inject(ToastService);
  private readonly currencyPipe = inject(CurrencyPipe);

  /** Hidden in gov mode, without a sponsoring org, or when every sponsoring org disables it by policy. */
  readonly available = toSignal(this.freeFamiliesPolicyService.showFreeFamilies$, {
    initialValue: false,
  });

  /** Environment-based: `PlatformUtilsService.isSelfHost()` is a build-time flag, false on desktop. */
  protected readonly selfHosted = toSignal(this.billingService.selfHost$, { initialValue: false });

  private readonly locale = toSignal(this.i18nService.locale$, { initialValue: "en-US" });

  private readonly userId$ = this.accountService.activeAccount$.pipe(
    map((account) => account?.id ?? null),
  );

  private readonly organizations = toSignal(
    this.userId$.pipe(
      switchMap((userId) =>
        userId == null ? of([]) : this.organizationService.organizations$(userId),
      ),
    ),
    { initialValue: [] as Organization[] },
  );

  /** Org ids whose Free Families sponsorship policy is turned on (the feature is disabled there). */
  private readonly policyDisabledOrgIds = toSignal(
    this.userId$.pipe(
      switchMap((userId) =>
        userId == null
          ? of([])
          : this.policyService.policiesByType$(PolicyType.FreeFamiliesSponsorship, userId),
      ),
      map(
        (policies) =>
          new Set<string>((policies ?? []).filter((p) => p.enabled).map((p) => p.organizationId)),
      ),
    ),
    { initialValue: new Set<string>() },
  );

  protected readonly redeemableOrganizations = computed(() => {
    const disabled = this.policyDisabledOrgIds();
    return this.organizations().filter(
      (org) => org.familySponsorshipAvailable && !disabled.has(org.id),
    );
  });

  protected readonly redeemOptions = computed(() =>
    this.redeemableOrganizations().map((org) => ({ label: org.name, value: org.id })),
  );

  protected readonly sponsorships = computed<SponsorshipRow[]>(() => {
    const disabled = this.policyDisabledOrgIds();
    // Track the locale so the status dates re-render on a language change.
    this.locale();
    return this.organizations()
      .filter((org) => org.familySponsorshipFriendlyName != null && !org.isAdminInitiated)
      .map((organization) => ({
        organization,
        statusText: this.statusText(organization),
        pendingDeletion: !!organization.familySponsorshipToDelete,
        canResend:
          !this.selfHosted() &&
          !organization.familySponsorshipValidUntil &&
          !disabled.has(organization.id),
      }));
  });

  protected readonly form = new FormGroup({
    organizationId: new FormControl<string>("", {
      nonNullable: true,
      validators: [Validators.required],
    }),
    email: new FormControl<string>("", {
      nonNullable: true,
      validators: [Validators.required, Validators.email],
      asyncValidators: [this.notActiveAccountEmail()],
    }),
  });

  constructor() {
    effect(() => {
      this.redeemableOrganizations();
      untracked(() => this.selectOnlyOrganization());
    });
  }

  protected readonly redeem = async () => {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.form.pending) {
      return;
    }

    const organizationId = this.form.controls.organizationId.value;
    const email = this.form.controls.email.value.trim();

    try {
      await this.apiService.postCreateSponsorship(organizationId, {
        sponsoredEmail: email,
        planSponsorshipType: PlanSponsorshipType.FamiliesForEnterprise,
        friendlyName: email,
      });
    } catch (e) {
      this.validationService.showError(e);
      return;
    }

    this.toastService.showToast({
      variant: "success",
      title: "",
      message: this.i18nService.t("sponsorshipCreated"),
    });
    this.form.reset();
    this.selectOnlyOrganization();
    await this.refresh();
  };

  /** Like the web vault, preselect the offer when there is exactly one to choose from. */
  private selectOnlyOrganization() {
    const organizations = this.redeemableOrganizations();
    if (organizations.length === 1 && this.form.controls.organizationId.value === "") {
      this.form.controls.organizationId.setValue(organizations[0].id);
    }
  }

  protected async resendEmail(org: Organization) {
    try {
      await this.organizationSponsorshipApiService.postResendOwnSponsorshipOffer(org.id);
      this.toastService.showToast({
        variant: "success",
        title: "",
        message: this.i18nService.t("emailSent"),
      });
    } catch (e) {
      this.validationService.showError(e);
    }
  }

  protected async removeSponsorship(org: Organization) {
    let content: string;
    try {
      content = await this.removeConfirmationText(org);
    } catch (e) {
      this.logService.error(e);
      this.validationService.showError(e);
      return;
    }

    const confirmed = await this.dialogService.openSimpleDialog({
      title: `${this.i18nService.t("removeSponsorship")}?`,
      content,
      acceptButtonText: { key: "remove" },
      type: "warning",
    });
    if (!confirmed) {
      return;
    }

    try {
      await this.organizationSponsorshipApiService.deleteRevokeSponsorship(org.id);
    } catch (e) {
      this.validationService.showError(e);
      return;
    }

    this.toastService.showToast({
      variant: "success",
      title: "",
      message: this.i18nService.t("reclaimedFreePlan"),
    });
    await this.refresh();
  }

  private async removeConfirmationText(org: Organization): Promise<string> {
    const friendlyName = org.familySponsorshipFriendlyName ?? "";
    if (!org.familySponsorshipValidUntil) {
      return this.i18nService.t(
        "updatedRevokeSponsorshipConfirmationForSentSponsorship",
        friendlyName,
      );
    }

    const tiers = await firstValueFrom(
      this.subscriptionPricingService.getPersonalSubscriptionPricingTiers$(),
    );
    const familiesTier = tiers.find((t) => t.id === PersonalSubscriptionPricingTierIds.Families);
    const annualPrice = familiesTier?.passwordManager.annualPrice ?? 0;
    const digitsInfo = Number.isInteger(annualPrice) ? "1.0-0" : "1.2-2";
    const formattedPrice =
      this.currencyPipe.transform(annualPrice, "USD", "symbol", digitsInfo) ?? `$${annualPrice}`;

    return this.i18nService.t(
      "revokeSponsorshipAcceptedWithPriceConfirmation",
      friendlyName,
      formattedPrice,
      formatDate(org.familySponsorshipValidUntil, "MM/dd/yyyy", this.locale()),
    );
  }

  private statusText(org: Organization): string {
    const status = sponsorshipStatus(org, this.selfHosted());
    if (status === SponsorshipStatus.RevokeWhenExpired && org.familySponsorshipValidUntil) {
      return this.i18nService.t(
        status,
        formatDate(org.familySponsorshipValidUntil, "MM/dd/yyyy", this.locale()),
      );
    }
    return this.i18nService.t(status);
  }

  private async refresh() {
    try {
      await this.syncService.fullSync(true);
    } catch (e) {
      this.logService.error(e);
    }
  }

  private notActiveAccountEmail(): AsyncValidatorFn {
    return async (control: AbstractControl): Promise<ValidationErrors | null> => {
      const value = typeof control.value === "string" ? control.value.trim().toLowerCase() : "";
      if (value === "") {
        return null;
      }
      const account = await firstValueFrom(this.accountService.activeAccount$);
      if (account?.email != null && account.email.toLowerCase() === value) {
        return { cannotSponsorSelf: { message: this.i18nService.t("cannotSponsorSelf") } };
      }
      return null;
    };
  }
}
