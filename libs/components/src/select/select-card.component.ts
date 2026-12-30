import {
  ChangeDetectionStrategy,
  Component,
  computed,
  contentChild,
  effect,
  input,
  viewChild,
} from "@angular/core";

import { I18nPipe } from "@bitwarden/ui-common";

import { ControlCardComponent } from "../form-control/control-card.component";
import { BitHintDirective } from "../form-control/hint.directive";
import { BitErrorComponent } from "../form-field/error.component";
import { BitFieldContainerDirective } from "../form-field/field-container.directive";
import { BitwardenIcon } from "../shared/icon";

import { SelectComponent } from "./select.component";

/**
 * A `bit-select` in a card, for lists of cards next to `bit-form-control-card`. The card's
 * `bit-label` labels the select, and its `bit-hint` and any error describe it.
 */
@Component({
  selector: "bit-select-card",
  templateUrl: "select-card.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ControlCardComponent, BitFieldContainerDirective, BitErrorComponent, I18nPipe],
  host: {
    // tw-min-w-0 lets the card shrink below its content's intrinsic min-width as a grid item,
    // so long labels truncate instead of widening the card past its track.
    class: "tw-block tw-min-w-0",
  },
})
export class SelectCardComponent {
  readonly icon = input<BitwardenIcon>();

  protected readonly select = contentChild.required<SelectComponent<unknown>>(SelectComponent);
  protected readonly field = computed(() => this.select().formFieldControl);

  private readonly hint = contentChild(BitHintDirective);
  private readonly error = viewChild(BitErrorComponent);

  constructor() {
    effect(() => {
      const describedBy = [this.error()?.id, this.hint()?.id].filter(Boolean).join(" ");
      this.field().ariaDescribedBy.set(describedBy || undefined);
    });
  }
}
