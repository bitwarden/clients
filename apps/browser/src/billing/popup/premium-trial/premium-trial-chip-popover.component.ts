import { DOCUMENT } from "@angular/common";
import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from "@angular/core";

import { PopoverComponent, PopoverModule, PopoverRef, PopoverService } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { findAnchor } from "./find-anchor";

/** The trial chip in the page's header, which the popover points at. */
const CHIP_SELECTOR = '[data-testid="premium-trial-chip"]';

/**
 * Tells a user who closed the reverse Premium trial welcome without choosing anything where the
 * trial lives: a popover under the trial chip reading "Explore Premium anytime". Placed on the
 * page that shows the welcome. Renders nothing itself: the popover is an overlay.
 */
@Component({
  selector: "app-premium-trial-chip-popover",
  template: `
    <bit-popover [title]="'premiumTrialExploreAnytimeTitle' | i18n" (closed)="close()">
      <!-- Takes the focus when the popover opens. Otherwise it lands on the close button, whose
           tooltip then shows over the popover. -->
      <span
        cdkFocusInitial
        tabindex="-1"
        class="tw-block focus-visible:tw-outline-none"
        data-testid="premium-trial-chip-popover-body"
      >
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
  private readonly document = inject(DOCUMENT);
  private readonly popoverService = inject(PopoverService);

  /** Set by the page when the popover should open. It opens once. */
  readonly show = input(false);

  private readonly popover = viewChild.required(PopoverComponent);
  private readonly popoverRef = signal<PopoverRef | undefined>(undefined);
  private readonly opened = signal(false);

  constructor() {
    effect(() => {
      if (!this.show()) {
        return;
      }
      untracked(() => {
        if (this.opened()) {
          return;
        }
        this.opened.set(true);
        void this.open();
      });
    });
  }

  private async open(): Promise<void> {
    const chip = await findAnchor(this.document, CHIP_SELECTOR);
    if (chip == null) {
      return;
    }
    this.popoverRef.set(this.popoverService.open(this.popover(), chip, { position: "below-end" }));
  }

  protected close(): void {
    this.popoverRef()?.close();
  }
}
