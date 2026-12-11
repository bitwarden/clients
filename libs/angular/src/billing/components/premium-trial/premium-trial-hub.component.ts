import { NgTemplateOutlet } from "@angular/common";
import { ChangeDetectionStrategy, Component, computed, inject, signal } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { Router } from "@angular/router";
import { of, switchMap } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import {
  AccordionComponent,
  BadgeModule,
  BitwardenIcon,
  ButtonModule,
  DialogModule,
  DialogRef,
  DialogService,
  IconModule,
  IconTileComponent,
  ItemModule,
  LinkModule,
  SegmentedCardComponent,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import {
  PremiumTrialExploreFeature,
  PremiumTrialHubFeatures,
  PremiumTrialTopFeature,
} from "./premium-trial-hub-features";
import { injectKeepPremiumLabel } from "./premium-trial-upgrade-label";

/** The length of a reverse Premium trial, used to show "Day n of 30". */
export const PREMIUM_TRIAL_LENGTH_DAYS = 30;

/** With this many days or fewer left, the hub says the trial is almost over. */
export const PREMIUM_TRIAL_ALMOST_OVER_DAYS = 2;

/**
 * Explains a reverse Premium trial to the user who is in one: which day they are on, the premium
 * features worth trying first, what else is included, and how to keep premium.
 */
@Component({
  templateUrl: "./premium-trial-hub.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AccordionComponent,
    BadgeModule,
    ButtonModule,
    DialogModule,
    I18nPipe,
    IconModule,
    IconTileComponent,
    ItemModule,
    LinkModule,
    NgTemplateOutlet,
    SegmentedCardComponent,
    TypographyModule,
  ],
})
export class PremiumTrialHubComponent {
  private readonly accountService = inject(AccountService);
  private readonly billingAccountProfileStateService = inject(BillingAccountProfileStateService);
  private readonly dialogRef = inject(DialogRef);
  private readonly hubFeatures = inject(PremiumTrialHubFeatures);
  private readonly i18nService = inject(I18nService);
  private readonly premiumUpgradePromptService = inject(PremiumUpgradePromptService);
  private readonly router = inject(Router);

  /** Supplied by the host app, which knows its own routes and which features this user can open. */
  protected readonly topFeatures = toSignal(
    this.accountService.activeAccount$.pipe(
      switchMap((account) => (account ? this.hubFeatures.topFeatures$(account.id) : of([]))),
    ),
    { initialValue: [] as PremiumTrialTopFeature[] },
  );

  protected readonly completedCount = computed(
    () => this.topFeatures().filter((feature) => feature.completed).length,
  );

  /** True once the user has tried every top feature the host app offers them. */
  protected readonly allCompleted = computed(
    () => this.topFeatures().length > 0 && this.completedCount() === this.topFeatures().length,
  );

  /** Once every top feature is tried the list folds away; the user can unfold it to look back. */
  protected readonly topFeaturesExpanded = signal(false);

  protected readonly exploreMoreFeatures = toSignal(
    this.accountService.activeAccount$.pipe(
      switchMap((account) => {
        if (!account) {
          return of([]);
        }
        return this.hubFeatures.exploreMoreFeatures$?.(account.id) ?? of([]);
      }),
    ),
    { initialValue: [] as PremiumTrialExploreFeature[] },
  );

  /**
   * "Explore more" takes the place of "Also included in your trial" once every top feature is
   * tried, in a client that has more features to suggest.
   */
  protected readonly showExploreMore = computed(
    () => this.allCompleted() && this.exploreMoreFeatures().length > 0,
  );

  protected readonly exploreMoreExpanded = signal(true);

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
    { initialValue: null },
  );

  /** In the last days of the trial the hub says so in its title. */
  private readonly almostOver = computed(() => {
    const trial = this.trial();
    return trial != null && trial.daysRemaining <= PREMIUM_TRIAL_ALMOST_OVER_DAYS;
  });

  protected readonly title = computed(() =>
    this.i18nService.t(this.almostOver() ? "premiumTrialAlmostOverTitle" : "premiumTrialHubTitle"),
  );

  /**
   * "Day 5 of 30 · No payment required", or in the last days how long until access ends. Empty
   * when there is no trial to describe.
   */
  protected readonly subtitle = computed(() => {
    const trial = this.trial();
    if (trial == null) {
      return "";
    }
    // The designs count the day as the days used so far: 25 days left is day 5, 2 days left is
    // day 28, and the first day is day 1.
    const day = Math.min(
      PREMIUM_TRIAL_LENGTH_DAYS,
      Math.max(1, PREMIUM_TRIAL_LENGTH_DAYS - trial.daysRemaining),
    );
    if (!this.almostOver()) {
      return this.i18nService.t("premiumTrialHubSubtitle", day, PREMIUM_TRIAL_LENGTH_DAYS);
    }
    return trial.daysRemaining <= 1
      ? this.i18nService.t("premiumTrialAlmostOverSubtitleOneDay", day, PREMIUM_TRIAL_LENGTH_DAYS)
      : this.i18nService.t(
          "premiumTrialAlmostOverSubtitle",
          day,
          PREMIUM_TRIAL_LENGTH_DAYS,
          trial.daysRemaining,
        );
  });

  protected readonly keepPremiumLabel = injectKeepPremiumLabel();

  static open(dialogService: DialogService) {
    return dialogService.open(PremiumTrialHubComponent);
  }

  protected async openFeature(feature: PremiumTrialTopFeature): Promise<void> {
    await this.openRoute(feature.route);
  }

  protected async openExploreFeature(feature: PremiumTrialExploreFeature): Promise<void> {
    if (feature.route == null) {
      return;
    }
    await this.openRoute(feature.route, () => this.hubFeatures.openExploreFeature?.(feature));
  }

  /** Closes the hub, then opens the route. `beforeOpen` runs between the two. */
  private async openRoute(route: string[], beforeOpen?: () => void | Promise<void>): Promise<void> {
    await this.dialogRef.close();
    await beforeOpen?.();
    await this.router.navigate(route);
  }

  protected async keepPremium(): Promise<void> {
    await this.dialogRef.close();
    await this.premiumUpgradePromptService.promptForPremium();
  }
}
