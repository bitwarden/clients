import { ChangeDetectionStrategy, Component } from "@angular/core";

import { CardComponent, SkeletonComponent, SkeletonTextComponent } from "@bitwarden/components";

/**
 * Placeholder for a Coverage insights table card: the search and export controls above four rows
 * of four columns. Stands in until the real table replaces it.
 */
@Component({
  selector: "app-pam-coverage-table-skeleton",
  templateUrl: "./coverage-table-skeleton.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CardComponent, SkeletonComponent, SkeletonTextComponent],
})
export class CoverageTableSkeletonComponent {
  protected readonly rows = [0, 1, 2, 3];
  protected readonly columns = ["tw-w-40", "tw-w-28", "tw-w-32", "tw-w-20"];
}
