import { ChangeDetectionStrategy, Component, computed, inject, input } from "@angular/core";

import { CoverageTile } from "@bitwarden/bit-pam";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { GovernanceTileComponent } from "./governance-tile.component";

/** The Coverage summary tiles, in the order the view model lists them. */
@Component({
  selector: "app-pam-governance-coverage-summary",
  templateUrl: "./governance-coverage-summary.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [GovernanceTileComponent],
  host: { class: "tw-block" },
})
export class GovernanceCoverageSummaryComponent {
  private readonly i18nService = inject(I18nService);

  readonly tiles = input.required<CoverageTile[]>();

  protected readonly rendered = computed(() =>
    this.tiles().map((tile) => ({
      id: tile.id,
      label: this.i18nService.t(tile.labelKey),
      value:
        tile.unit === "percent"
          ? this.i18nService.t("pamCoveragePercent", tile.value)
          : tile.value.toString(),
      subLabel: this.i18nService.t(tile.subLabelKey, ...tile.subLabelArgs),
    })),
  );
}
