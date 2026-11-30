import { ChangeDetectionStrategy, Component, inject } from "@angular/core";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import {
  ButtonModule,
  DialogModule,
  DialogRef,
  DialogService,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { PREMIUM_TRIAL_LENGTH_DAYS } from "./premium-trial-hub.component";

/**
 * Tells a user their reverse Premium trial has ended and offers the upgrade. Opened by
 * `PremiumTrialEndPromptService`, once for each account on a device.
 */
@Component({
  templateUrl: "./premium-trial-ended-dialog.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, DialogModule, I18nPipe, TypographyModule],
})
export class PremiumTrialEndedDialogComponent {
  private readonly dialogRef = inject(DialogRef);
  private readonly i18nService = inject(I18nService);
  private readonly premiumUpgradePromptService = inject(PremiumUpgradePromptService);

  /** "Day 30 of 30". */
  protected readonly day = this.i18nService.t(
    "premiumTrialEndedDay",
    PREMIUM_TRIAL_LENGTH_DAYS,
    PREMIUM_TRIAL_LENGTH_DAYS,
  );

  static open(dialogService: DialogService) {
    return dialogService.open(PremiumTrialEndedDialogComponent);
  }

  protected async keepPremium(): Promise<void> {
    await this.dialogRef.close();
    await this.premiumUpgradePromptService.promptForPremium();
  }
}
