import { ChangeDetectionStrategy, Component, inject } from "@angular/core";

import { PremiumUpgradeNudgeService } from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";
import {
  ButtonModule,
  DIALOG_DATA,
  DialogModule,
  DialogRef,
  DialogService,
  IconModule,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { injectKeepPremiumIcon, injectKeepPremiumLabel } from "./premium-trial-upgrade-label";

export type PremiumTrialReminderDialogData = {
  /** Days left in the trial when the reminder opens. */
  daysRemaining: number;
};

/**
 * Reminds a user that their reverse Premium trial ends in a few days, with a way to keep premium
 * or do nothing. Opened by `PremiumTrialEndPromptService`, once for each account on a device.
 */
@Component({
  templateUrl: "./premium-trial-reminder-dialog.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, DialogModule, I18nPipe, IconModule, TypographyModule],
})
export class PremiumTrialReminderDialogComponent {
  private readonly dialogRef = inject(DialogRef);
  private readonly premiumUpgradeNudgeService = inject(PremiumUpgradeNudgeService);

  protected readonly data = inject<PremiumTrialReminderDialogData>(DIALOG_DATA);
  protected readonly keepPremiumLabel = injectKeepPremiumLabel();
  protected readonly keepPremiumIcon = injectKeepPremiumIcon();

  static open(dialogService: DialogService, data: PremiumTrialReminderDialogData) {
    return dialogService.open(PremiumTrialReminderDialogComponent, { data });
  }

  protected async keepPremium(): Promise<void> {
    await this.dialogRef.close();
    await this.premiumUpgradeNudgeService.openPremiumCheckout();
  }
}
