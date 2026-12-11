import { ChangeDetectionStrategy, Component, computed, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { of, switchMap } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import {
  BillingAccountProfileStateService,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { BerryComponent, ChipActionComponent, DialogService } from "@bitwarden/components";

import { PremiumTrialChipBerry } from "./premium-trial-chip-berry";
import { PremiumTrialEndPromptService } from "./premium-trial-end-prompt.service";
import { PremiumTrialHubComponent } from "./premium-trial-hub.component";

/** Finds the chip's button on the page, for something that points at it. */
export const PREMIUM_TRIAL_CHIP_TEST_ID = "premium-trial-chip";
export const PREMIUM_TRIAL_CHIP_SELECTOR = `[data-testid="${PREMIUM_TRIAL_CHIP_TEST_ID}"]`;

/**
 * Shows a user in a reverse Premium trial how many days are left, and opens the trial hub. For 7
 * days after the trial ends it reads "Trial ended" and opens the trial-ended prompt, until the
 * user chooses the Free plan. Renders nothing for anyone else: users who were not given a trial,
 * users who have premium personally or from an organization, and users whose trial is behind them.
 *
 * Shared by the browser extension, web vault and desktop app. The host app must provide
 * `PremiumUpgradePromptService` and `PremiumTrialHubFeatures` in its root injector: the chip is
 * constructed wherever it is placed, and the hub it opens is created outside the chip.
 */
@Component({
  selector: "app-premium-trial-chip",
  // With nothing to show, the chip must take no space: an empty element in a page header is still
  // a flex item, and its gap would shift the buttons beside it for every user without a trial.
  host: { "[class.tw-hidden]": "!(visible() && trial())" },
  template: `
    @if (visible() && label(); as chipLabel) {
      <span class="tw-relative tw-inline-flex">
        <button
          type="button"
          bit-chip-action
          variant="accent-primary"
          startIcon="bwi-premium"
          [attr.data-testid]="chipTestId"
          [label]="chipLabel"
          [attr.aria-label]="accessibleName()"
          (click)="open()"
        ></button>
        @if (berry()) {
          <!-- Decorative: pinned to the chip's top right corner and hidden from screen readers. -->
          <bit-berry
            type="status"
            variant="premium"
            aria-hidden="true"
            data-testid="premium-trial-berry"
            class="tw-pointer-events-none tw-absolute -tw-right-1 -tw-top-1"
          ></bit-berry>
        }
      </span>
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BerryComponent, ChipActionComponent],
})
export class PremiumTrialChipComponent {
  protected readonly chipTestId = PREMIUM_TRIAL_CHIP_TEST_ID;

  private readonly accountService = inject(AccountService);
  private readonly billingAccountProfileStateService = inject(BillingAccountProfileStateService);
  private readonly dialogService = inject(DialogService);
  private readonly i18nService = inject(I18nService);
  private readonly premiumTrialEndPromptService = inject(PremiumTrialEndPromptService);

  private readonly chipBerry = inject(PremiumTrialChipBerry, { optional: true });

  private readonly account = toSignal(this.accountService.activeAccount$, { initialValue: null });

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

  /** The teal dot, in a client that has one, until the chip is selected. */
  protected readonly berry = toSignal(
    this.accountService.activeAccount$.pipe(
      switchMap((account) => {
        if (!account) {
          return of(false);
        }
        return this.chipBerry?.visible$(account.id) ?? of(false);
      }),
    ),
    { initialValue: false },
  );

  protected readonly label = computed(() => {
    const trial = this.trial();
    if (trial == null) {
      return null;
    }
    if (trial.status === PremiumTrialStatus.Ended) {
      return this.i18nService.t("premiumTrialEnded");
    }
    return trial.daysRemaining === 1
      ? this.i18nService.t("premiumTrialOneDayRemaining")
      : this.i18nService.t("premiumTrialDaysRemaining", trial.daysRemaining);
  });

  /** What a screen reader announces: the diamond that says "Premium" to sighted users is hidden. */
  protected readonly accessibleName = computed(() => {
    const trial = this.trial();
    if (trial == null) {
      return null;
    }
    if (trial.status === PremiumTrialStatus.Ended) {
      return this.i18nService.t("premiumTrialChipEndedLabel");
    }
    return trial.daysRemaining === 1
      ? this.i18nService.t("premiumTrialChipOneDayLabel")
      : this.i18nService.t("premiumTrialChipDaysLabel", trial.daysRemaining);
  });

  protected async open(): Promise<void> {
    const account = this.account();
    if (account && this.berry()) {
      await this.chipBerry?.clear(account.id);
    }
    if (this.trial()?.status === PremiumTrialStatus.Ended) {
      // The trial hub describes a running trial. Once it has ended, the chip reopens the choice
      // between keeping premium and the Free plan.
      if (account) {
        await this.premiumTrialEndPromptService.openTrialEnded(account.id);
      }
      return;
    }
    PremiumTrialHubComponent.open(this.dialogService);
  }
}
