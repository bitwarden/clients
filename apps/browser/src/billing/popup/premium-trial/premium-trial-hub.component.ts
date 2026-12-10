import { CurrencyPipe } from "@angular/common";
import { ChangeDetectionStrategy, Component, computed, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { Router } from "@angular/router";
import { catchError, from, map, of, switchMap } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { BillingApiServiceAbstraction } from "@bitwarden/common/billing/abstractions/billing-api.service.abstraction";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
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

import { HealthAccessService } from "../../../dirt/health/popup/services/health-access.service";
import { BrowserPremiumUpgradePromptService } from "../services/browser-premium-upgrade-prompt.service";

/** The length of a reverse Premium trial, used to show "Day n of 30". */
export const PREMIUM_TRIAL_LENGTH_DAYS = 30;

type TopFeature = {
  titleKey: string;
  descriptionKey: string;
  route: string[];
  testId: string;
};

/**
 * Explains a reverse Premium trial to the user who is in one: which day they are on, the premium
 * features worth trying first, what else is included, and how to keep premium.
 */
@Component({
  templateUrl: "./premium-trial-hub.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, DialogModule, I18nPipe, IconModule, ItemModule, TypographyModule],
  // The dialog is created outside the component that opened it, and the popup has no app-wide
  // PremiumUpgradePromptService, so the hub provides the browser implementation itself.
  providers: [
    CurrencyPipe,
    { provide: PremiumUpgradePromptService, useClass: BrowserPremiumUpgradePromptService },
  ],
})
export class PremiumTrialHubComponent {
  private readonly accountService = inject(AccountService);
  private readonly billingAccountProfileStateService = inject(BillingAccountProfileStateService);
  private readonly billingApiService = inject(BillingApiServiceAbstraction);
  private readonly currencyPipe = inject(CurrencyPipe);
  private readonly dialogRef = inject(DialogRef);
  private readonly healthAccessService = inject(HealthAccessService);
  private readonly i18nService = inject(I18nService);
  private readonly platformUtilsService = inject(PlatformUtilsService);
  private readonly premiumUpgradePromptService = inject(PremiumUpgradePromptService);
  private readonly router = inject(Router);

  private readonly healthFeature: TopFeature = {
    titleKey: "premiumTrialHealthReports",
    descriptionKey: "premiumTrialHealthReportsDesc",
    route: ["/tabs/health"],
    testId: "premium-trial-hub-health",
  };

  private readonly otherTopFeatures: TopFeature[] = [
    {
      titleKey: "premiumTrialShareViaLink",
      descriptionKey: "premiumTrialShareViaLinkDesc",
      route: ["/tabs/vault"],
      testId: "premium-trial-hub-share",
    },
    {
      titleKey: "premiumTrialSendFiles",
      descriptionKey: "premiumTrialSendFilesDesc",
      route: ["/tabs/send"],
      testId: "premium-trial-hub-send",
    },
  ];

  /**
   * Health has its own availability rules (a feature flag, and no organization above Free or
   * Families), separate from the trial. Its route guard turns away anyone who fails them, so the
   * hub only offers Health to users who can open it.
   */
  private readonly healthEnabled = toSignal(
    this.accountService.activeAccount$.pipe(
      switchMap((account) =>
        account ? this.healthAccessService.healthEnabled$(account.id) : of(false),
      ),
    ),
    { initialValue: false },
  );

  protected readonly topFeatures = computed(() =>
    this.healthEnabled() ? [this.healthFeature, ...this.otherTopFeatures] : this.otherTopFeatures,
  );

  protected readonly alsoIncluded: { key: string; icon: BitwardenIcon }[] = [
    { key: "premiumTrialVerificationCodes", icon: "bwi-clock" },
    { key: "emergencyAccess", icon: "bwi-user" },
    { key: "premiumTrialFileAttachments", icon: "bwi-paperclip" },
    { key: "premiumTrialArchive", icon: "bwi-archive" },
  ];

  private readonly trial = toSignal(
    this.accountService.activeAccount$.pipe(
      switchMap((account) =>
        account ? this.billingAccountProfileStateService.premiumTrial$(account.id) : of(null),
      ),
    ),
    { initialValue: null },
  );

  /** "Day 5 of 30 · No payment required". Empty when there is no trial to describe. */
  protected readonly subtitle = computed(() => {
    const trial = this.trial();
    if (trial == null) {
      return "";
    }
    const day = Math.min(
      PREMIUM_TRIAL_LENGTH_DAYS,
      Math.max(1, PREMIUM_TRIAL_LENGTH_DAYS - trial.daysRemaining + 1),
    );
    return this.i18nService.t("premiumTrialHubSubtitle", day, PREMIUM_TRIAL_LENGTH_DAYS);
  });

  /** The premium plan is billed yearly; the design quotes it per month. Null until it loads. */
  private readonly monthlyPrice = toSignal(
    from(this.billingApiService.getPremiumPlan()).pipe(
      map((plan) => this.currencyPipe.transform(plan.seat.price / 12, "USD", "symbol", "1.2-2")),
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

  protected async openFeature(feature: TopFeature): Promise<void> {
    await this.dialogRef.close();
    await this.router.navigate(feature.route);
  }

  protected async keepPremium(): Promise<void> {
    await this.dialogRef.close();
    await this.premiumUpgradePromptService.promptForPremium();
  }
}
