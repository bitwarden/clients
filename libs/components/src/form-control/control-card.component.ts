import { NgTemplateOutlet } from "@angular/common";
import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
} from "@angular/core";

import { IconTileComponent } from "../icon-tile";
import { BitwardenIcon } from "../shared/icon";
import { TypographyDirective } from "../typography/typography.directive";

let nextId = 0;

/**
 * A bordered card with an optional leading icon, a `bit-label` and `bit-hint`, and trailing
 * content. It does not connect to any form control; `bit-form-control-card` builds on it for
 * switches, checkboxes and radios. Use it directly when the trailing content is an action, such as
 * a button.
 */
@Component({
  selector: "bit-control-card",
  templateUrl: "control-card.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet, TypographyDirective, IconTileComponent],
  host: {
    "[class]": "hostClasses()",
  },
})
export class ControlCardComponent {
  readonly icon = input<BitwardenIcon>();

  /** Shows the text and icon as inactive. */
  readonly disabled = input(false, { transform: booleanAttribute });

  /** The id of the element that holds the label, for a control's `aria-labelledby`. */
  readonly labelId = input(`bit-control-card-${nextId++}-label`);

  /** The id of the control the label is for. Clicking the label focuses or toggles it. */
  readonly labelFor = input<string>();

  /**
   * Makes the whole card a click target for the `labelFor` control, with hover, checked and focus
   * styles. For checkable controls such as switches, checkboxes and radios.
   */
  readonly checkable = input(false, { transform: booleanAttribute });

  /** Native tooltip text for a `checkable` card. */
  readonly title = input<string | null>(null);

  protected readonly hostClasses = computed(() =>
    [
      "tw-flex tw-flex-1 tw-min-w-0 tw-items-center tw-relative tw-isolate tw-p-4 tw-border tw-border-solid tw-border-border-base tw-rounded-xl tw-justify-between tw-gap-4 tw-transition-colors",
      "[&_bit-hint]:tw-leading-4 [&_bit-hint]:tw-mt-0",
      ...(this.checkable()
        ? [
            // tw-outline-none supports forced colors mode; ring utility does not
            "has-[input:focus-visible]:tw-ring-2 has-[input:focus-visible]:tw-outline-none has-[input:focus-visible]:tw-ring-border-focus has-[input:focus-visible]:tw-border-transparent",
            ...(this.disabled()
              ? []
              : [
                  "has-[label:hover]:tw-border-border-brand-soft has-[input:checked]:tw-bg-bg-brand-softer has-[input:checked]:hover:tw-bg-bg-brand-soft",
                ]),
          ]
        : []),
    ].join(" "),
  );
}
