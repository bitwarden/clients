import { Dialog } from "@angular/cdk/dialog";
import { DOCUMENT } from "@angular/common";
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from "@angular/core";
import { firstValueFrom } from "rxjs";

import { PopoverComponent, PopoverModule, PopoverRef, PopoverService } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { findAnchor } from "./find-anchor";
import { PREMIUM_TRIAL_CHIP_SELECTOR } from "./premium-trial-chip.component";
import { PremiumTrialWelcomeService } from "./premium-trial-welcome.service";

/**
 * Tells a user who closed the reverse Premium trial welcome without choosing anything where the
 * trial lives: a popover under the trial chip reading "Explore Premium anytime". Placed on the
 * page that shows the welcome. Renders nothing itself: the popover is an overlay.
 */
@Component({
  selector: "app-premium-trial-chip-popover",
  template: `
    <bit-popover [title]="'premiumTrialExploreAnytimeTitle' | i18n" (closed)="close()">
      <!-- bit-popover puts the opening focus on its title, so nothing here asks for it. -->
      <span class="tw-block" data-testid="premium-trial-chip-popover-body">
        {{ "premiumTrialExploreAnytimeBody" | i18n }}
      </span>
    </bit-popover>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, PopoverModule],
  // Keeps the empty host from taking up room as a flex item on the page it is placed in.
  host: { class: "tw-hidden" },
})
export class PremiumTrialChipPopoverComponent {
  private readonly dialog = inject(Dialog);
  private readonly document = inject(DOCUMENT);
  private readonly popoverService = inject(PopoverService);
  private readonly premiumTrialWelcomeService = inject(PremiumTrialWelcomeService);

  private readonly popover = viewChild.required(PopoverComponent);
  private readonly popoverRef = signal<PopoverRef | undefined>(undefined);
  private readonly destroyed = signal(false);

  constructor() {
    inject(DestroyRef).onDestroy(() => this.destroyed.set(true));
    effect(() => {
      if (!this.premiumTrialWelcomeService.pointToChip()) {
        return;
      }
      untracked(() => {
        this.premiumTrialWelcomeService.chipPointedTo();
        void this.open();
      });
    });
  }

  private async open(): Promise<void> {
    // The page may have another dialog up under the welcome, which this must not open over.
    await firstValueFrom(this.dialog.afterAllClosed);
    const chip = await findAnchor(this.document, PREMIUM_TRIAL_CHIP_SELECTOR, this.destroyed);
    // Null when the chip never appeared or the page was left while this waited.
    if (chip == null) {
      return;
    }
    this.popoverRef.set(this.popoverService.open(this.popover(), chip, { position: "below-end" }));
  }

  protected close(): void {
    this.popoverRef()?.close();
  }
}
