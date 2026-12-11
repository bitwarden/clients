import { CdkTrapFocus } from "@angular/cdk/a11y";
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
} from "@angular/core";

import {
  ButtonModule,
  DIALOG_DATA,
  DialogModule,
  IconButtonModule,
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

export type PremiumTrialWelcomeDialogData = {
  /** The length of the trial in days. */
  lengthDays: number;
};

/**
 * Welcomes a new user who was given a reverse Premium trial: says premium is unlocked for the
 * length of the trial with no card, and offers the two ways to get items into the vault. Its
 * illustration is the static end state of the design's animation, which is not built.
 *
 * It draws its own frame instead of using `bit-dialog`, because the design puts a full-width
 * illustration above the title. That leaves it to name the dialog and place focus itself.
 */
@Component({
  templateUrl: "./premium-trial-welcome-dialog.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ButtonModule,
    CdkTrapFocus,
    DialogModule,
    I18nPipe,
    IconButtonModule,
    SvgModule,
    TypographyModule,
  ],
  // The same footprint as a bit-dialog: the full width of a narrow window, capped on a wide one,
  // and never taller than the window. The section scrolls when the sheet would be.
  host: { class: "tw-flex tw-max-h-[90vh] tw-w-screen tw-flex-col md:tw-max-w-lg" },
})
export class PremiumTrialWelcomeDialogComponent {
  private readonly dialogRef = inject<DialogRef<PremiumTrialWelcomeResult>>(DialogRef);

  private readonly elementRef = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly titleId = "premium-trial-welcome-title";
  protected readonly trialLengthDays =
    inject<PremiumTrialWelcomeDialogData>(DIALOG_DATA).lengthDays;
  protected readonly vaultIllustration = PremiumTrialWelcomeVault;

  constructor() {
    // bit-dialog names the dialog after its title; without it, that falls to this component. The
    // element with the dialog role is the container the dialog service wraps this component in.
    afterNextRender(() => {
      this.elementRef.nativeElement
        .closest('[role="dialog"]')
        ?.setAttribute("aria-labelledby", this.titleId);
    });
  }

  static open(dialogService: DialogService, data: PremiumTrialWelcomeDialogData) {
    return dialogService.open<PremiumTrialWelcomeResult, PremiumTrialWelcomeDialogData>(
      PremiumTrialWelcomeDialogComponent,
      { data },
    );
  }

  /** Closing without choosing gives no result. */
  protected async close(): Promise<void> {
    await this.dialogRef.close();
  }

  protected async importItems(): Promise<void> {
    await this.dialogRef.close(PremiumTrialWelcomeResult.ImportItems);
  }

  protected async addItem(): Promise<void> {
    await this.dialogRef.close(PremiumTrialWelcomeResult.AddItem);
  }
}
