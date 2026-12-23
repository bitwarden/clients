import {
  ChangeDetectionStrategy,
  Component,
  effect,
  ElementRef,
  inject,
  signal,
  viewChild,
} from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { map, take } from "rxjs";

import { AbstractThemingService } from "@bitwarden/angular/platform/services/theming/theming.service.abstraction";
import { ThemeTypes } from "@bitwarden/common/platform/enums";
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

const LIGHT_ANIMATION = "../../../images/premium-trial/vault-welcome-animation.mp4";
const DARK_ANIMATION = "../../../images/premium-trial/vault-welcome-animation.dark.mp4";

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
 * Welcomes a new user who was given a reverse Premium trial, and offers the two ways to get items
 * into the vault.
 */
@Component({
  templateUrl: "./premium-trial-welcome-dialog.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, DialogModule, I18nPipe, SvgModule, TypographyModule],
})
export class PremiumTrialWelcomeDialogComponent {
  private readonly dialogRef = inject<DialogRef<PremiumTrialWelcomeResult>>(DialogRef);

  protected readonly trialLengthDays =
    inject<PremiumTrialWelcomeDialogData>(DIALOG_DATA).lengthDays;
  protected readonly vaultIllustration = PremiumTrialWelcomeVault;

  /**
   * The video for the theme the sheet opened in; `undefined` until the theme is known. It does not
   * follow a later theme change, which would cut the animation off partway.
   */
  protected readonly animationSrc = toSignal(
    inject(AbstractThemingService).theme$.pipe(
      take(1),
      map((theme) => (theme === ThemeTypes.Dark ? DARK_ANIMATION : LIGHT_ANIMATION)),
    ),
  );

  /** Set when the video cannot be loaded. */
  protected readonly animationFailed = signal(false);

  private readonly animation = viewChild<ElementRef<HTMLVideoElement>>("vaultAnimation");

  constructor() {
    effect(() => this.startAnimation());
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
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      this.showEndState();
      return;
    }
    // A browser that blocks the video from playing leaves the end state, not a frozen first frame.
    video.play().catch(() => this.showEndState());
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
