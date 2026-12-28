import { ChangeDetectionStrategy, Component, computed, contentChild, effect } from "@angular/core";

import {
  BitFieldContainerDirective,
  ControlCardComponent,
  FormFieldModule,
  SelectComponent,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

let nextId = 0;

/**
 * A `bit-select` in a card, for lists of cards next to `bit-form-control-card`. The card's
 * `bit-label` labels the select, and its `bit-hint` and any error describe it.
 */
@Component({
  selector: "app-settings-select-card",
  templateUrl: "settings-select-card.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BitFieldContainerDirective, ControlCardComponent, FormFieldModule, I18nPipe],
  host: {
    // tw-min-w-0 lets the card shrink below its content's intrinsic min-width as a grid item,
    // so long labels truncate instead of widening the card past its track.
    class: "tw-block tw-min-w-0",
  },
})
export class SettingsSelectCardComponent {
  protected readonly select = contentChild.required<SelectComponent<unknown>>(SelectComponent);
  protected readonly field = computed(() => this.select().formFieldControl);

  private readonly id = `app-settings-select-card-${nextId++}`;
  protected readonly hintId = `${this.id}-hint`;
  protected readonly errorId = `${this.id}-error`;

  constructor() {
    effect(() => {
      const describedBy = [this.field().hasError() && this.errorId, this.hintId]
        .filter(Boolean)
        .join(" ");
      this.field().ariaDescribedBy.set(describedBy);
    });
  }
}
