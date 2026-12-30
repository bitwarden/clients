import { ChangeDetectionStrategy, Component, input } from "@angular/core";

import { CardComponent } from "@bitwarden/components";

let nextId = 0;

/**
 * One Coverage summary tile: a label over a value and its sub-label. Named by its label as a group,
 * so a screen reader announces the value and sub-label together under it.
 */
@Component({
  selector: "app-pam-governance-tile",
  templateUrl: "./governance-tile.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CardComponent],
  host: { class: "tw-block" },
})
export class GovernanceTileComponent {
  readonly label = input.required<string>();
  readonly value = input.required<string>();
  readonly subLabel = input.required<string>();

  protected readonly labelId = `pam-governance-tile-label-${nextId++}`;
}
