import { ChangeDetectionStrategy, Component, computed, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { of, switchMap } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import {
  BillingAccountProfileStateService,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import { ChipActionComponent, DialogService } from "@bitwarden/components";

import { BrowserPremiumUpgradePromptService } from "../services/browser-premium-upgrade-prompt.service";

import { PremiumTrialHubComponent } from "./premium-trial-hub.component";

/**
 * Shows a user in a reverse Premium trial how many days are left, and opens the trial hub.
 * Renders nothing for anyone else: users who were not given a trial, and users who have premium
 * personally or from an organization.
 */
@Component({
  selector: "app-premium-trial-chip",
  // With nothing to show, the chip must take no space: an empty element in a page header is still
  // a flex item, and its gap would shift the buttons beside it for every user without a trial.
  host: { "[class.tw-hidden]": "!trial()" },
  template: `
    @if (trial()) {
      <button
        type="button"
        bit-chip-action
        variant="accent-primary"
        startIcon="bwi-premium"
        data-testid="premium-trial-chip"
        [label]="label()"
        [attr.aria-label]="accessibleName()"
        (click)="open()"
      ></button>
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ChipActionComponent],
  // The popup has no app-wide PremiumUpgradePromptService. Each consumer provides the browser
  // implementation itself, and without this the chip would fail to construct on every page that
  // hosts it.
  providers: [
    { provide: PremiumUpgradePromptService, useClass: BrowserPremiumUpgradePromptService },
  ],
})
export class PremiumTrialChipComponent {
  private readonly accountService = inject(AccountService);
  private readonly billingAccountProfileStateService = inject(BillingAccountProfileStateService);
  private readonly dialogService = inject(DialogService);
  private readonly i18nService = inject(I18nService);
  private readonly premiumUpgradePromptService = inject(PremiumUpgradePromptService);

  protected readonly trial = toSignal(
    this.accountService.activeAccount$.pipe(
      switchMap((account) =>
        account ? this.billingAccountProfileStateService.premiumTrial$(account.id) : of(null),
      ),
    ),
    { initialValue: null },
  );

  protected readonly label = computed(() => {
    const trial = this.trial();
    if (trial == null) {
      return "";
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
    if (this.trial()?.status === PremiumTrialStatus.Ended) {
      // The trial hub describes an active trial. Once the trial has ended the chip is a way to
      // upgrade.
      await this.premiumUpgradePromptService.promptForPremium();
      return;
    }
    PremiumTrialHubComponent.open(this.dialogService);
  }
}
