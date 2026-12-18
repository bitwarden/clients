import { ChangeDetectionStrategy, Component, computed, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { firstValueFrom, of, switchMap } from "rxjs";

import {
  injectPremiumMonthlyPrice,
  PremiumTrialEndPromptService,
} from "@bitwarden/angular/billing/components/premium-trial";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import {
  BillingAccountProfileStateService,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import { IconModule, TypographyModule } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

/**
 * The card at the bottom of the side navigation that tells a user in a reverse Premium trial how
 * many days are left, or that it has ended, and offers Keep Premium. Renders nothing, and takes no
 * space, for anyone else.
 */
@Component({
  selector: "app-desktop-premium-trial-card",
  host: { "[class.tw-hidden]": "!(visible() && trial())" },
  template: `
    @if (visible() && title(); as cardTitle) {
      <section
        class="tw-flex tw-flex-col tw-gap-2 tw-rounded-lg tw-border tw-border-solid tw-border-border-accent-primary-soft tw-bg-bg-accent-primary-soft tw-p-3"
        data-testid="premium-trial-card"
      >
        <h2
          bitTypography="body1"
          class="tw-m-0 tw-flex tw-items-center tw-gap-2 tw-font-medium tw-text-fg-accent-primary-strong"
          data-testid="premium-trial-card-title"
        >
          <bit-icon name="bwi-premium" aria-hidden="true"></bit-icon>
          {{ cardTitle }}
        </h2>
        <p
          bitTypography="body2"
          class="tw-m-0 tw-text-fg-accent-primary-strong"
          data-testid="premium-trial-card-body"
        >
          {{ body() }}
        </p>
        <button
          type="button"
          class="tw-inline-flex tw-items-center tw-gap-2 tw-self-start tw-rounded-full tw-border tw-border-solid tw-border-border-accent-primary-strong tw-bg-bg-accent-primary-strong tw-px-3 tw-py-1 tw-text-sm tw-font-medium tw-text-fg-contrast hover:tw-bg-bg-accent-primary-stronger"
          data-testid="premium-trial-card-keep-premium"
          (click)="keepPremium()"
        >
          {{ "premiumTrialKeepPremium" | i18n }}
          <bit-icon name="bwi-arrow-right" aria-hidden="true"></bit-icon>
        </button>
      </section>
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconModule, I18nPipe, TypographyModule],
})
export class DesktopPremiumTrialCardComponent {
  private readonly accountService = inject(AccountService);
  private readonly billingAccountProfileStateService = inject(BillingAccountProfileStateService);
  private readonly i18nService = inject(I18nService);
  private readonly premiumTrialEndPromptService = inject(PremiumTrialEndPromptService);
  private readonly premiumUpgradePromptService = inject(PremiumUpgradePromptService);

  private readonly monthlyPrice = injectPremiumMonthlyPrice();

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

  protected readonly body = computed(() => {
    const price = this.monthlyPrice();
    return price == null
      ? this.i18nService.t("premiumTrialCardBodyNoPrice")
      : this.i18nService.t("premiumTrialCardBody", price);
  });

  protected async keepPremium(): Promise<void> {
    if (this.trial()?.status !== PremiumTrialStatus.Ended) {
      await this.premiumUpgradePromptService.promptForPremium();
      return;
    }
    const account = await firstValueFrom(this.accountService.activeAccount$);
    if (account) {
      await this.premiumTrialEndPromptService.openTrialEnded(account.id);
    }
  }
}
