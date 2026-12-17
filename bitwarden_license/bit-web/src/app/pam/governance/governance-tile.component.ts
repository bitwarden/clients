import { ChangeDetectionStrategy, Component, input } from "@angular/core";

import { CardComponent, TypographyModule } from "@bitwarden/components";

/**
 * One raw figure on the Coverage page: a label, the figure and a short caption. A tile exists only
 * for a metric computed over the whole organization: the page does not render one for anything
 * else, so there is no dash, partial or unavailable look here. There is no score: tiles state
 * counts and nothing else.
 */
@Component({
  selector: "app-governance-tile",
  templateUrl: "./governance-tile.component.html",
  imports: [CardComponent, TypographyModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GovernanceTileComponent {
  readonly label = input.required<string>();
  readonly value = input.required<number | string>();
  /** A short line under the figure. */
  readonly caption = input<string | null>(null);
  /** `large` is the overview hero figure. */
  readonly size = input<"base" | "large">("base");
}
