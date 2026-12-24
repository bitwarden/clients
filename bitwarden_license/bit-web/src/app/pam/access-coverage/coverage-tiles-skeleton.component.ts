import { ChangeDetectionStrategy, Component } from "@angular/core";

import { CardComponent, SkeletonComponent, SkeletonTextComponent } from "@bitwarden/components";

/** Placeholder for the Coverage insights summary tiles: a label, a value and a sub-label each. */
@Component({
  selector: "app-pam-coverage-tiles-skeleton",
  templateUrl: "./coverage-tiles-skeleton.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CardComponent, SkeletonComponent, SkeletonTextComponent],
})
export class CoverageTilesSkeletonComponent {
  protected readonly tiles = [0, 1, 2];
}
