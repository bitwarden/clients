import { ChangeDetectionStrategy, Component, computed, inject, input } from "@angular/core";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { CardComponent, SkeletonComponent } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import type { CoverageSummary } from "./governance-coverage";
import { GovernanceTileComponent } from "./governance-tile.component";

/** Skeleton bar widths for the label, the value and the caption of each loading card. */
const LOADING_CARDS = [
  { label: "tw-w-40", value: "tw-w-24", caption: "tw-w-48" },
  { label: "tw-w-40", value: "tw-w-24", caption: "tw-w-48" },
  { label: "tw-w-40", value: "tw-w-24", caption: "tw-w-48" },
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

  private readonly i18nService = inject(I18nService);

  /** What the gaps are spread across, or that there are none. Nothing while the list is unavailable. */
  protected readonly gapsCaption = computed<string | null>(() => {
    const { gaps, gapFolders } = this.summary();
    if (gaps === 0) {
      return this.i18nService.t("pamGovernanceCoverageGapsNoneCaption");
    }
    if (gapFolders == null || gapFolders === 0) {
      return null;
    }
    return gapFolders === 1
      ? this.i18nService.t("pamGovernanceCoverageGapsCaptionOneSharedFolder")
      : this.i18nService.t("pamGovernanceCoverageGapsCaptionSharedFolderRevised", gapFolders);
  });

  protected readonly anyShown = computed(() => {
    const { gaps, folders, items } = this.summary();
    return gaps != null || folders != null || items != null;
  });
}
