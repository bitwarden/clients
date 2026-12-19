import { FocusableOption } from "@angular/cdk/a11y";
import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  linkedSignal,
} from "@angular/core";

import { MenuCloseDirective } from "./menu-close.directive";

/**
 * Shared menu-item appearance — padding, rounding, focus ring, and disabled
 * states — without a `display` utility, so it composes with `tw-block` (menu
 * items) or `tw-flex` (e.g. `bit-filter-option`). Exported so the filter menu can
 * match `bitMenuItem` exactly.
 */
export const menuItemBaseStyles = [
  "tw-w-full",
  "tw-p-2",
  "tw-rounded-lg",
  "!tw-no-underline",
  "tw-cursor-pointer",
  "tw-border-none",
  "tw-bg-background",
  "tw-text-left",
  "focus-visible:tw-z-50",
  "focus-visible:tw-outline-none",
  "focus-visible:tw-ring-2",
  "focus-visible:tw-rounded-lg",
  "focus-visible:tw-ring-inset",
  "focus-visible:tw-ring-border-focus",
  "active:!tw-ring-0",
  "active:!tw-ring-offset-0",
  "disabled:hover:tw-bg-background",
  "disabled:tw-cursor-default",
  "disabled:!tw-text-fg-inactive",
  "aria-disabled:hover:tw-bg-background",
  "aria-disabled:tw-cursor-default",
  "aria-disabled:!tw-text-fg-inactive",
];

/** The default (primary) menu-item text/hover colors. */
export const menuItemPrimaryStyles = [
  "tw-text-fg-body",
  "hover:tw-text-fg-heading",
  "hover:tw-bg-bg-brand-softer",
  "focus-visible:tw-text-fg-heading",
  "focus-visible:tw-bg-bg-brand-softer",
];

@Component({
  selector: "[bitMenuItem]",
  templateUrl: "menu-item.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  hostDirectives: [MenuCloseDirective],
  host: {
    "[class]": "classList()",
    role: "menuitem",
    tabindex: "-1",
    "[attr.disabled]": "disabled || null",
  },
})
export class MenuItemComponent implements FocusableOption {
  readonly variant = input<"primary" | "danger">("primary");

  protected readonly computedStyles = computed(() => {
    switch (this.variant()) {
      case "primary":
        return menuItemPrimaryStyles;
      case "danger":
        return [
          "tw-text-fg-danger",
          "hover:tw-text-fg-danger-strong",
          "hover:tw-bg-bg-danger-soft",
          "focus-visible:tw-text-fg-danger-strong",
          "focus-visible:tw-bg-bg-danger-soft",
        ];
      default:
        return [];
    }
  });

  protected readonly classList = computed(() => [
    "tw-block",
    "[&:disabled_bit-berry]:tw-hidden",
    "[&[aria-disabled=true]_bit-berry]:tw-hidden",
    ...menuItemBaseStyles,
    ...this.computedStyles(),
  ]);

  readonly elementRef = inject<ElementRef<HTMLButtonElement>>(ElementRef);

  readonly disabledInput = input(false, { alias: "disabled", transform: booleanAttribute });

  // Follows the input but stays writable: consumers (e.g. copy-cipher-field) set it imperatively.
  private readonly disabledState = linkedSignal(() => this.disabledInput());

  /** `FocusableOption` reads this as a plain property to skip disabled items. */
  get disabled(): boolean {
    return this.disabledState();
  }
  set disabled(value: boolean) {
    this.disabledState.set(value);
  }

  focus() {
    this.elementRef.nativeElement.focus();
  }
}
