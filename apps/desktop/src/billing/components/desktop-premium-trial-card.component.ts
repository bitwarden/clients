import { ChangeDetectionStrategy, Component, computed, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { firstValueFrom, of, switchMap } from "rxjs";

import { PremiumTrialEndPromptService } from "@bitwarden/angular/billing/components/premium-trial";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import {
  BillingAccountProfileStateService,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { PremiumUpgradeNudgeService } from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { ButtonModule, CalloutModule } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { DesktopPremiumTrialCardBodyComponent } from "./desktop-premium-trial-card-body.component";

/**
 * Tells a user in a reverse Premium trial how many days are left, or that it has ended, and offers
 * Keep Premium. Renders nothing, and takes no space, for anyone else.
 */
@Component({
  selector: "app-desktop-premium-trial-card",
  host: { "[class.tw-hidden]": "!(visible() && trial())" },
  template: `
    @if (visible() && title(); as cardTitle) {
      <bit-callout
        type="accent-primary"
        icon="bwi-premium"
        class="[&_aside]:!tw-m-0"
        data-testid="premium-trial-card"
        [title]="cardTitle"
      >
        <app-desktop-premium-trial-card-body data-testid="premium-trial-card-body" />
        <button
          slot="end"
          id="desktop-premium-trial-card_button_keep-premium"
          type="button"
          bitButton
          buttonType="accentPrimary"
          size="small"
          endIcon="bwi-arrow-right"
          data-testid="premium-trial-card-keep-premium"
          (click)="keepPremium()"
        >
          {{ "premiumTrialKeepPremium" | i18n }}
        </button>
      </bit-callout>
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, CalloutModule, DesktopPremiumTrialCardBodyComponent, I18nPipe],
})
export class DesktopPremiumTrialCardComponent {
  private readonly accountService = inject(AccountService);
  private readonly billingAccountProfileStateService = inject(BillingAccountProfileStateService);
  private readonly i18nService = inject(I18nService);
  private readonly premiumTrialEndPromptService = inject(PremiumTrialEndPromptService);
  private readonly premiumUpgradeNudgeService = inject(PremiumUpgradeNudgeService);

  protected readonly visible = toSignal(
    this.accountService.activeAccount$.pipe(
      switchMap((account) =>
        account ? this.premiumTrialEndPromptService.chipVisible$(account.id) : of(false),
      ),
    ),
    { initialValue: false },
  );

  protected readonly trial = toSignal(
    this.accountService.activeAccount$.pipe(
      switchMap((account) =>
        account ? this.billingAccountProfileStateService.premiumTrial$(account.id) : of(null),
      ),
    ),
    { initialValue: null },
  );

  protected readonly title = computed(() => {
    const trial = this.trial();
    if (trial == null) {
      return null;
    }
    if (trial.status === PremiumTrialStatus.Ended) {
      return this.i18nService.t("premiumTrialCardEnded");
    }
    return trial.daysRemaining === 1
      ? this.i18nService.t("premiumTrialCardOneDayLeft")
      : this.i18nService.t("premiumTrialCardDaysLeft", trial.daysRemaining);
  });

  protected async keepPremium(): Promise<void> {
    if (this.trial()?.status !== PremiumTrialStatus.Ended) {
      await this.premiumUpgradeNudgeService.openPremiumCheckout();
      return;
    }
    const account = await firstValueFrom(this.accountService.activeAccount$);
    if (account) {
      await this.premiumTrialEndPromptService.openTrialEnded(account.id);
    }
  }
}
