import { ChangeDetectionStrategy, Component, computed, input } from "@angular/core";

import { CardComponent, SkeletonComponent } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import type { CoverageSummary } from "./governance-coverage";
import { GovernanceTileComponent } from "./governance-tile.component";

/** Skeleton bar widths for the label, the value and the caption of each loading card. */
const LOADING_CARDS = [
  { label: "tw-w-24", value: "tw-w-16", caption: "tw-w-40" },
  { label: "tw-w-36", value: "tw-w-20", caption: "tw-w-32" },
  { label: "tw-w-28", value: "tw-w-20", caption: "tw-w-32" },
] as const;

/**
 * The summary strip above the bypassing-items table: gaps, shared folders covered and items
 * covered. Each card is shown only for a metric that is not `null`; a hidden metric leaves no zero,
 * dash or note, and with every metric hidden nothing renders, heading included. Cards are
 * {@link GovernanceTileComponent}s.
 */
@Component({
  selector: "app-governance-coverage-summary",
  templateUrl: "./governance-coverage-summary.component.html",
  imports: [CardComponent, GovernanceTileComponent, I18nPipe, SkeletonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GovernanceCoverageSummaryComponent {
  readonly summary = input.required<CoverageSummary>();
  readonly loading = input(false);

  protected readonly loadingCards = LOADING_CARDS;

  protected readonly anyShown = computed(() => {
    const { gaps, folders, items } = this.summary();
    return gaps != null || folders != null || items != null;
  });
}
