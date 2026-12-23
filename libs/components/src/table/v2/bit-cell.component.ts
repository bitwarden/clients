import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  ViewEncapsulation,
} from "@angular/core";

import { TypographyModule } from "../../typography";

import { TABLE_PRESENTATION } from "./table-presentation";

/**
 * A body cell. Renders a `<div role="cell">` internally with cell sizing
 * (height, padding) and the slot vocabulary for rich cells: `slot=start`,
 * default, `slot=secondary`, `slot=end`.
 *
 * The component host is `display: contents` so the inner cell div becomes
 * the direct grid item of the parent `<bit-row>`. Vertical centering is
 * handled by the inner div's flex layout (replacing the table-cell
 * `vertical-align: middle` of the previous `<td>`-based implementation).
 *
 * Plain cells use only the default slot — `<bit-cell>{{ value }}</bit-cell>` —
 * and the slot layout collapses around the single child.
 *
 * Also available as an attribute (`<label bit-cell>`) when the cell needs to be
 * a specific element — e.g. a `label` so the whole cell toggles a checkbox
 * inside it.
 */
@Component({
  selector: "bit-cell, [bit-cell]",
  // Loads the item end-slot spacing for cells marked `data-bit-item-end-slot`. Shared with
  // `ItemComponent`; see the comment there.
  styleUrl: "../../item/item.component.css",
  encapsulation: ViewEncapsulation.None,
  templateUrl: "./bit-cell.component.html",
  imports: [TypographyModule],
  host: {
    class: "tw-contents",
  },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BitCellComponent {
  private readonly presentation = inject(TABLE_PRESENTATION, { optional: true });

  protected readonly isItemEndSlot = computed(() => this.presentation?.() === "list");

  /** Truncate the default and secondary slots on overflow. Default `true`. */
  readonly truncate = input(true);

  /**
   * Overflow behavior shared by the default and secondary slots.
   *
   * We are not using `tw-truncate` because it applies `overflow-hidden`; instead we need
   * `overflow-clip` so we can use `overflow-clip-margin` and prevent focus rings of child elements
   * from getting cut off. Text still ellipses: `text-overflow` applies to any non-`visible`
   * overflow.
   */
  protected readonly contentClasses = computed(() =>
    this.truncate()
      ? "tw-overflow-clip [overflow-clip-margin:4px] tw-text-ellipsis tw-whitespace-nowrap"
      : "tw-text-wrap tw-break-words",
  );
}
