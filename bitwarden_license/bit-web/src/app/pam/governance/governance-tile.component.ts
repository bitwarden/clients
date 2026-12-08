import {
  ChangeDetectionStrategy,
  Component,
  booleanAttribute,
  computed,
  input,
} from "@angular/core";
import { RouterLink } from "@angular/router";

import {
  BitwardenIcon,
  CardComponent,
  IconTileComponent,
  LinkModule,
  ProgressBarComponent,
  TypographyModule,
} from "@bitwarden/components";

/**
 * One raw figure on the Access coverage page. A tile exists only for a metric computed over the
 * whole organization: the page does not render one for anything else, so there is no dash, partial
 * or unavailable look here. There is no score: tiles state counts and nothing else.
 */
@Component({
  selector: "app-governance-tile",
  templateUrl: "./governance-tile.component.html",
  imports: [
    CardComponent,
    IconTileComponent,
    LinkModule,
    ProgressBarComponent,
    RouterLink,
    TypographyModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GovernanceTileComponent {
  readonly label = input.required<string>();
  readonly value = input.required<number | string>();
  readonly icon = input<BitwardenIcon>("bwi-lock");
  /** "X of Y governed": shows a progress bar, with its label as the caption, when set. */
  readonly progress = input<{ value: number; total: number; label: string } | null>(null);
  /** A short line under the figure. A progress label is used when no caption is given. */
  readonly captionText = input<string | null>(null, { alias: "caption" });
  /** `large` is the overview hero figure. */
  readonly size = input<"base" | "large">("base");
  /** Draws the figure in the danger color when it is non-zero. */
  readonly emphasis = input(false, { transform: booleanAttribute });
  readonly link = input<string[] | null>(null);
  /** Query parameters for {@link link}, such as a filter the target page opens with. */
  readonly linkQueryParams = input<Record<string, string> | null>(null);
  readonly linkLabel = input<string | null>(null);

  protected readonly emphasized = computed(() => this.emphasis() && Number(this.value()) > 0);

  protected readonly caption = computed(() => this.captionText() ?? this.progress()?.label ?? null);

  protected readonly percent = computed(() => {
    const progress = this.progress();
    if (progress == null || progress.total === 0) {
      return 0;
    }
    return Math.round((progress.value / progress.total) * 100);
  });
}
