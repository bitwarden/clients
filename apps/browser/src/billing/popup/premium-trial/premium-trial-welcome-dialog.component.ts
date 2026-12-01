import { ChangeDetectionStrategy, Component, inject } from "@angular/core";

import { PREMIUM_TRIAL_LENGTH_DAYS } from "@bitwarden/angular/billing/components/premium-trial";
import {
  ButtonModule,
  DialogModule,
  DialogRef,
  DialogService,
  SvgModule,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { PremiumTrialWelcomeVault } from "./premium-trial-welcome-vault.icon";

/** What the user chose in the welcome sheet. Closing it without choosing gives no result. */
export const PremiumTrialWelcomeResult = Object.freeze({
  ImportItems: "importItems",
  AddItem: "addItem",
} as const);
export type PremiumTrialWelcomeResult =
  (typeof PremiumTrialWelcomeResult)[keyof typeof PremiumTrialWelcomeResult];

/**
 * Welcomes a new user who was given a reverse Premium trial: says premium is unlocked for 30 days
 * with no card, and offers the two ways to get items into the vault. Its illustration is the
 * static end state of the design's animation, which is not built.
 */
@Component({
  templateUrl: "./premium-trial-welcome-dialog.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, DialogModule, I18nPipe, SvgModule, TypographyModule],
})
export class PremiumTrialWelcomeDialogComponent {
  private readonly dialogRef = inject<DialogRef<PremiumTrialWelcomeResult>>(DialogRef);

  protected readonly trialLengthDays = PREMIUM_TRIAL_LENGTH_DAYS;
  protected readonly vaultIllustration = PremiumTrialWelcomeVault;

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
