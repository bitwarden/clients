import { CurrencyPipe } from "@angular/common";
import { ChangeDetectionStrategy, Component, computed, effect, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { Router } from "@angular/router";
import { catchError, map, of, switchMap } from "rxjs";

import {
  PremiumTrialHubFeatures,
  PremiumTrialTopFeature,
} from "@bitwarden/angular/billing/components/premium-trial";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import {
  BillingAccountProfileStateService,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { PremiumUpgradeNudgeService } from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";
import { SubscriptionPricingServiceAbstraction } from "@bitwarden/common/billing/abstractions/subscription-pricing.service.abstraction";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import {
  BitwardenIcon,
  ButtonModule,
  DialogModule,
  DialogRef,
  DialogService,
  IconModule,
  ItemModule,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

/**
 * Explains a reverse Premium trial to the user who is in one: which day they are on, the premium
 * features worth trying first, what else is included, and how to keep premium.
 */
@Component({
  templateUrl: "./premium-trial-hub.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, DialogModule, I18nPipe, IconModule, ItemModule, TypographyModule],
  providers: [CurrencyPipe],
})
export class PremiumTrialHubComponent {
  private readonly accountService = inject(AccountService);
  private readonly billingAccountProfileStateService = inject(BillingAccountProfileStateService);
  private readonly currencyPipe = inject(CurrencyPipe);
  private readonly dialogRef = inject(DialogRef);
  private readonly hubFeatures = inject(PremiumTrialHubFeatures);
  private readonly i18nService = inject(I18nService);
  private readonly platformUtilsService = inject(PlatformUtilsService);
  private readonly premiumUpgradeNudgeService = inject(PremiumUpgradeNudgeService);
  private readonly router = inject(Router);
  private readonly subscriptionPricingService = inject(SubscriptionPricingServiceAbstraction);

  /** Supplied by the host app, which knows its own routes and which features this user can open. */
  protected readonly topFeatures = toSignal(
    this.accountService.activeAccount$.pipe(
      switchMap((account) => (account ? this.hubFeatures.topFeatures$(account.id) : of([]))),
    ),
    { initialValue: [] as PremiumTrialTopFeature[] },
  );

  protected readonly alsoIncluded: { key: string; icon: BitwardenIcon }[] = [
    { key: "premiumTrialVerificationCodes", icon: "bwi-clock" },
    { key: "premiumTrialEmergencyAccess", icon: "bwi-user" },
    { key: "premiumTrialFileAttachments", icon: "bwi-paperclip" },
    { key: "premiumTrialArchive", icon: "bwi-archive" },
  ];

  private readonly trial = toSignal(
    this.accountService.activeAccount$.pipe(
      switchMap((account) =>
        account ? this.billingAccountProfileStateService.premiumTrial$(account.id) : of(null),
      ),
    ),
    // `undefined` until the trial has been read, so that "no trial" is not mistaken for it.
    { initialValue: undefined },
  );

  constructor() {
    // The hub describes an active trial, so it closes once the trial ends or is no longer the
    // user's, as after a purchase.
    effect(() => {
      const trial = this.trial();
      if (trial !== undefined && trial?.status !== PremiumTrialStatus.Active) {
        void this.dialogRef.close();
      }
    });
  }

  /** "Day 5 of 30 · No payment required". `null` when there is no trial to describe. */
  protected readonly subtitle = computed(() => {
    const trial = this.trial();
    if (trial == null) {
      return null;
    }
    const lengthDays = trial.lengthDays;
    if (lengthDays == null) {
      return this.i18nService.t("premiumTrialNoPaymentRequired");
    }
    // The day and the days left always add up to one more than the trial's length: day 1 has
    // 30 days left, day 28 has 3 and day 30 has 1.
    const day = Math.min(lengthDays, Math.max(1, lengthDays + 1 - trial.daysRemaining));
    return this.i18nService.t("premiumTrialHubSubtitle", day, lengthDays);
  });

  /** The premium plan is billed yearly; the design quotes it per month. Null until it loads. */
  private readonly monthlyPrice = toSignal(
    this.subscriptionPricingService.getPremiumSubscriptionPricingTier$().pipe(
      map((tier) => tier.passwordManager.annualPrice),
      map((annualPrice) =>
        annualPrice == null
          ? null
          : this.currencyPipe.transform(annualPrice / 12, "USD", "symbol", "1.2-2"),
      ),
      // The hub is still useful without the price, so a failed lookup only drops it from the button.
      catchError(() => of(null)),
    ),
    { initialValue: null },
  );

  protected readonly keepPremiumLabel = computed(() => {
    const price = this.monthlyPrice();
    if (price == null) {
      return this.i18nService.t("premiumTrialKeepPremium");
    }
    // A "$1" in a substitution crashes the Safari extension, as in `premium-v2.component.ts`.
    const safePrice = this.platformUtilsService.isSafari() ? price.replace("$", "$$$") : price;
    return this.i18nService.t("premiumTrialKeepPremiumPerMonth", safePrice);
  });

  static open(dialogService: DialogService) {
    return dialogService.open(PremiumTrialHubComponent);
  }

  protected async openFeature(feature: PremiumTrialTopFeature): Promise<void> {
    await this.dialogRef.close();
    await this.router.navigate(feature.route);
  }

  protected async keepPremium(): Promise<void> {
    await this.dialogRef.close();
    await this.premiumUpgradeNudgeService.openPremiumCheckout();
  }
}
