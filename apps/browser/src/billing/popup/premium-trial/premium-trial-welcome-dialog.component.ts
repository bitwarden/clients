import { NgTemplateOutlet } from "@angular/common";
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  signal,
  viewChild,
} from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";

import {
  ButtonModule,
  DIALOG_DATA,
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

export type PremiumTrialWelcomeDialogData = {
  /** The length of the trial in days. */
  lengthDays: number;
};

/**
 * Welcomes a new user who was given a reverse Premium trial: says premium is unlocked for the
 * length of the trial with no card, and offers the two ways to get items into the vault. Its
 * illustration is the design's vault animation, played once. It jumps to its end state when the
 * sheet closes or a choice is made, and is shown at its end state to a user who prefers reduced
 * motion. Where video is not supported the still end state is shown instead.
 */
@Component({
  templateUrl: "./premium-trial-welcome-dialog.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, DialogModule, I18nPipe, NgTemplateOutlet, SvgModule, TypographyModule],
})
export class PremiumTrialWelcomeDialogComponent {
  private readonly dialogRef = inject<DialogRef<PremiumTrialWelcomeResult>>(DialogRef);

  protected readonly trialLengthDays =
    inject<PremiumTrialWelcomeDialogData>(DIALOG_DATA).lengthDays;
  protected readonly vaultIllustration = PremiumTrialWelcomeVault;

  /** Set when the video cannot be loaded, so the still illustration is shown instead. */
  protected readonly animationFailed = signal(false);

  private readonly animation = viewChild<ElementRef<HTMLVideoElement>>("vaultAnimation");

  constructor() {
    afterNextRender(() => this.startAnimation());
    this.dialogRef.closed.pipe(takeUntilDestroyed()).subscribe(() => this.showEndState());
  }

  static open(dialogService: DialogService, data: PremiumTrialWelcomeDialogData) {
    return dialogService.open<PremiumTrialWelcomeResult, PremiumTrialWelcomeDialogData>(
      PremiumTrialWelcomeDialogComponent,
      { data },
    );
  }

  protected async importItems(): Promise<void> {
    this.showEndState();
    await this.dialogRef.close(PremiumTrialWelcomeResult.ImportItems);
  }

  protected async addItem(): Promise<void> {
    this.showEndState();
    await this.dialogRef.close(PremiumTrialWelcomeResult.AddItem);
  }

  private startAnimation(): void {
    const video = this.animation()?.nativeElement;
    if (video == null) {
      return;
    }
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      this.showEndState();
      return;
    }
    // A browser that blocks the video from playing leaves the end state, not a frozen first frame.
    video.play()?.catch(() => this.showEndState());
  }

  private showEndState(): void {
    const video = this.animation()?.nativeElement;
    if (video == null) {
      return;
    }
    video.pause();
    if (Number.isFinite(video.duration)) {
      video.currentTime = video.duration;
    } else {
      video.addEventListener("loadedmetadata", () => (video.currentTime = video.duration), {
        once: true,
      });
    }
  }
}
