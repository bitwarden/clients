import { formatDate } from "@angular/common";
import { ChangeDetectionStrategy, Component, computed, inject, LOCALE_ID } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { Router } from "@angular/router";
import { firstValueFrom, lastValueFrom, of, switchMap } from "rxjs";

import { injectPremiumMonthlyPrice } from "@bitwarden/angular/billing/components/premium-trial";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import {
  BillingAccountProfileStateService,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { PersonalSubscriptionPricingTierIds } from "@bitwarden/common/billing/types/subscription-pricing-tier";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { SyncService } from "@bitwarden/common/platform/sync";
import {
  BadgeModule,
  ButtonModule,
  DialogService,
  IconModule,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";
import {
  UnifiedUpgradeDialogComponent,
  UnifiedUpgradeDialogStatus,
  UnifiedUpgradeDialogStep,
} from "@bitwarden/web-vault/app/billing/individual/upgrade/unified-upgrade-dialog/unified-upgrade-dialog.component";

/**
 * The subscription page for a user in a reverse Premium trial, and for the days after it ends:
 * when the trial ends or ended, what happens next, and Keep Premium.
 */
@Component({
  templateUrl: "./premium-trial-subscription.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BadgeModule, ButtonModule, I18nPipe, IconModule, TypographyModule],
})
export class PremiumTrialSubscriptionComponent {
  private readonly accountService = inject(AccountService);
  private readonly billingAccountProfileStateService = inject(BillingAccountProfileStateService);
  private readonly dialogService = inject(DialogService);
  private readonly i18nService = inject(I18nService);
  private readonly locale = inject(LOCALE_ID);
  private readonly router = inject(Router);
  private readonly syncService = inject(SyncService);

  protected readonly monthlyPrice = injectPremiumMonthlyPrice();

  protected readonly trial = toSignal(
    this.accountService.activeAccount$.pipe(
      switchMap((account) =>
        account ? this.billingAccountProfileStateService.premiumTrial$(account.id) : of(null),
      ),
    ),
    { initialValue: null },
  );

  protected readonly ended = computed(() => this.trial()?.status === PremiumTrialStatus.Ended);

  protected readonly endDate = computed(() => {
    const trial = this.trial();
    return trial == null ? "" : formatDate(trial.endDate, "longDate", this.locale);
  });

  /** The sentence that says when the trial ends or ended, split so that the date is bold. */
  protected readonly dateParts = computed(() => {
    const date = this.endDate();
    return this.dateSentence()
      .split(date)
      .flatMap((text, index) =>
        index === 0
          ? [{ text, bold: false }]
          : [
              { text: date, bold: true },
              { text, bold: false },
            ],
      );
  });

  private readonly dateSentence = computed(() => {
    const trial = this.trial();
    if (trial == null) {
      return "";
    }
    if (this.ended()) {
      return this.i18nService.t("premiumTrialSubscriptionEndedOn", this.endDate());
    }
    return trial.daysRemaining === 1
      ? this.i18nService.t("premiumTrialSubscriptionEndsOnOneDay", this.endDate())
      : this.i18nService.t("premiumTrialSubscriptionEndsOn", this.endDate(), trial.daysRemaining);
  });

  protected readonly upgradeLabel = computed(() =>
    this.i18nService.t(this.ended() ? "upgradeToPremium" : "premiumTrialKeepPremium"),
  );

  protected async upgrade(): Promise<void> {
    const account = await firstValueFrom(this.accountService.activeAccount$);
    if (account == null) {
      return;
    }

    const dialogRef = UnifiedUpgradeDialogComponent.open(this.dialogService, {
      data: {
        account,
        initialStep: UnifiedUpgradeDialogStep.Payment,
        selectedPlan: PersonalSubscriptionPricingTierIds.Premium,
      },
    });
    const result = await lastValueFrom(dialogRef.closed);

    if (result?.status === UnifiedUpgradeDialogStatus.UpgradedToPremium) {
      await this.syncService.fullSync(true);
      await this.router.navigate(["/settings/subscription/user-subscription"], {
        onSameUrlNavigation: "reload",
      });
    }
  }
}
