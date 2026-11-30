import { ChangeDetectionStrategy, Component, inject } from "@angular/core";

import { PREMIUM_TRIAL_LENGTH_DAYS } from "@bitwarden/angular/billing/components/premium-trial";
import {
  ButtonModule,
  DialogModule,
  DialogRef,
  DialogService,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

/** What the user chose in the welcome sheet. Closing it without choosing gives no result. */
export const PremiumTrialWelcomeResult = Object.freeze({
  ImportItems: "importItems",
  AddItem: "addItem",
} as const);
export type PremiumTrialWelcomeResult =
  (typeof PremiumTrialWelcomeResult)[keyof typeof PremiumTrialWelcomeResult];

/**
 * Welcomes a new user who was given a reverse Premium trial: says premium is unlocked for 30 days
 * with no card, and offers the two ways to get items into the vault.
 */
@Component({
  templateUrl: "./premium-trial-welcome-dialog.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, DialogModule, I18nPipe, TypographyModule],
})
export class PremiumTrialWelcomeDialogComponent {
  private readonly dialogRef = inject<DialogRef<PremiumTrialWelcomeResult>>(DialogRef);

  protected readonly trialLengthDays = PREMIUM_TRIAL_LENGTH_DAYS;

  static open(dialogService: DialogService) {
    return dialogService.open<PremiumTrialWelcomeResult>(PremiumTrialWelcomeDialogComponent);
  }

  protected async importItems(): Promise<void> {
    await this.dialogRef.close(PremiumTrialWelcomeResult.ImportItems);
  }

  protected async addItem(): Promise<void> {
    await this.dialogRef.close(PremiumTrialWelcomeResult.AddItem);
  }
}
