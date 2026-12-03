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

import { BitTableToolbarComponent, PopoverService } from "@bitwarden/components";
import { CoachmarkComponent, CoachmarkService } from "@bitwarden/vault";

import { VaultPopupTourService } from "../../../services/vault-popup-tour.service";

/**
 * The vault tour's filter steps: the toolbar's chip row, then the chip {@link VaultPopupTourService}
 * picked when it started the tour — inline when it fits, otherwise its row in the toolbar's "More"
 * menu, which the tour holds open. All live in the toolbar's own template, so the popovers open
 * from code rather than from `[bitPopoverAnchorFor]`.
 */
@Component({
  selector: "app-vault-filters-tour",
  templateUrl: "vault-filters-tour.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CoachmarkComponent],
})
export class VaultFiltersTourComponent {
  private readonly coachmarkService = inject(CoachmarkService);
  private readonly vaultTourService = inject(VaultPopupTourService);
  private readonly popoverService = inject(PopoverService);

  /** The toolbar whose chip row, chips and "More" menu rows the steps anchor to. */
  readonly toolbar = input.required<BitTableToolbarComponent>();

  private readonly filtersCoachmark = viewChild.required<CoachmarkComponent>("filtersCoachmark");
  private readonly sharedFoldersCoachmark =
    viewChild.required<CoachmarkComponent>("sharedFoldersCoachmark");

  /** Whether the tour opened the "More" menu for its shared folders step and it's still up. */
  private readonly tourOpenedFilterMenu = signal(false);

  private readonly showCoachmarks = effect((onCleanup) => {
    const toolbar = this.toolbar();

    if (this.coachmarkService.isStepActive("filters")) {
      const ref = this.popoverService.open(this.filtersCoachmark().popover(), toolbar.filterChips, {
        position: this.coachmarkService.getStepPosition("filters"),
        spotlight: true,
      });
      onCleanup(() => ref.close());
      return;
    }

    // The tour drops this step when it has no chip to point at.
    const key = untracked(() => this.vaultTourService.sharedFoldersRow());
    if (this.coachmarkService.isStepActive("sharedFolders") && key) {
      const chip = toolbar.filterChip(key);
      const row = toolbar.filterRow(key);
      // Decided once, when the step starts: the chip row doesn't re-pack while the menu is open.
      const inline = untracked(chip) != null;
      if (!inline) {
        untracked(() => {
          this.vaultTourService.filterMenuOpen.set(true);
          this.tourOpenedFilterMenu.set(true);
        });
      }
      const ref = this.popoverService.open(
        this.sharedFoldersCoachmark().popover(),
        inline ? chip : row,
        {
          position: this.coachmarkService.getStepPosition("sharedFolders"),
          spotlight: true,
        },
      );
      onCleanup(() => {
        ref.close();
        // Cleared before the menu closes, so moving off the step doesn't read as the user closing it.
        this.tourOpenedFilterMenu.set(false);
        this.vaultTourService.filterMenuOpen.set(false);
      });
    }
  });

  /** Closing the menu takes the shared folders step's anchor with it, so it ends the tour. */
  private readonly endTourOnFilterMenuClose = effect(() => {
    if (this.tourOpenedFilterMenu() && !this.vaultTourService.filterMenuOpen()) {
      untracked(() => {
        this.tourOpenedFilterMenu.set(false);
        void this.coachmarkService.completeTour();
      });
    }
  });
}
