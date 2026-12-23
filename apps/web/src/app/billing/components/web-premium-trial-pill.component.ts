import { ChangeDetectionStrategy, Component, computed, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { RouterLink } from "@angular/router";
import { of, switchMap } from "rxjs";

import { PremiumTrialEndPromptService } from "@bitwarden/angular/billing/components/premium-trial";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import {
  BillingAccountProfileStateService,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { IconModule, TypographyModule } from "@bitwarden/components";

/**
 * Tells a user in a reverse Premium trial how many days are left, or that it has ended, and leads
 * to the subscription page. Renders nothing, and takes no space, for anyone else.
 */
@Component({
  selector: "app-web-premium-trial-pill",
  host: { "[class.tw-hidden]": "!(visible() && title())" },
  template: `
    @if (visible() && title(); as pillTitle) {
      <a
        routerLink="/settings/subscription"
        bitTypography="body2"
        class="tw-flex tw-min-h-12 tw-w-full tw-items-center tw-gap-2 tw-rounded-xl tw-border tw-border-solid tw-border-border-accent-primary-soft tw-bg-bg-accent-primary-soft tw-py-1.5 tw-pe-2 tw-ps-4 tw-text-fg-accent-primary-strong hover:tw-bg-bg-accent-primary-medium hover:tw-no-underline tw-outline-none focus-visible:tw-ring focus-visible:tw-ring-border-nav-focus"
        data-testid="premium-trial-pill"
      >
        <bit-icon name="bwi-premium" aria-hidden="true"></bit-icon>
        <span class="tw-flex-1">{{ pillTitle }}</span>
        <bit-icon
          name="bwi-angle-right"
          class="tw-w-8 tw-text-center tw-text-xl tw-text-fg-heading"
          aria-hidden="true"
        ></bit-icon>
      </a>
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconModule, RouterLink, TypographyModule],
})
export class WebPremiumTrialPillComponent {
  private readonly accountService = inject(AccountService);
  private readonly billingAccountProfileStateService = inject(BillingAccountProfileStateService);
  private readonly i18nService = inject(I18nService);
  private readonly premiumTrialEndPromptService = inject(PremiumTrialEndPromptService);

  protected readonly visible = toSignal(
    this.accountService.activeAccount$.pipe(
      switchMap((account) =>
        account ? this.premiumTrialEndPromptService.chipVisible$(account.id) : of(false),
      ),
    ),
    { initialValue: false },
  );

  private readonly trial = toSignal(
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
      return this.i18nService.t("premiumTrialPillEnded");
    }
    return trial.daysRemaining === 1
      ? this.i18nService.t("premiumTrialPillOneDayLeft")
      : this.i18nService.t("premiumTrialPillDaysLeft", trial.daysRemaining);
  });
}
