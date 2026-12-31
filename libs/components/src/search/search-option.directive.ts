import { Highlightable } from "@angular/cdk/a11y";
import { Directive, ElementRef, inject, output, signal } from "@angular/core";

import { menuItemBaseStyles, menuItemPrimaryStyles } from "../menu/menu-item.component";

let nextId = 0;

/**
 * Provided by `bit-search`, so options can close its list without importing it.
 * @internal
 */
export abstract class SearchOptionParent {
  abstract closeListbox(): void;
}

/**
 * A suggestion in a `bit-search` with `combobox` set. Put it on the element that wraps the
 * consumer's own option template; `bit-search` gives it its role, id and active state, and selects
 * it on click or Enter.
 */
@Directive({
  selector: "[bitSearchOption]",
  host: {
    role: "option",
    "[id]": "id",
    "[attr.aria-selected]": "active()",
    "[class]": "classes",
    "(click)": "select($event)",
  },
})
export class SearchOptionDirective implements Highlightable {
  private readonly parent = inject(SearchOptionParent);
  private readonly elementRef = inject<ElementRef<HTMLElement>>(ElementRef);

  /** Emits the click or Enter keydown that selected this option. */
  readonly selected = output<MouseEvent | KeyboardEvent>();

  /** @internal */
  readonly id = `bit-search-option-${nextId++}`;
  protected readonly active = signal(false);

  // Matches `bitMenuItem` and its label's type. Focus stays on the input, so the active option
  // takes the menu item's focus ring and colors through `aria-selected`; a variant also outranks the
  // base `tw-bg-background`.
  protected readonly classes = [
    "tw-block",
    "tw-text-sm",
    "tw-font-medium",
    ...menuItemBaseStyles,
    ...menuItemPrimaryStyles,
    "aria-selected:tw-ring-2",
    "aria-selected:tw-ring-inset",
    "aria-selected:tw-ring-border-focus",
    "aria-selected:tw-bg-bg-brand-softer",
    "aria-selected:tw-text-fg-heading",
  ];

  /** @internal */
  setActiveStyles() {
    this.active.set(true);
    // Focus stays on the input, so the browser won't scroll the active option into view itself.
    this.elementRef.nativeElement.scrollIntoView?.({ block: "nearest" });
  }

  /** @internal */
  setInactiveStyles() {
    this.active.set(false);
  }

  /** @internal */
  select(event: MouseEvent | KeyboardEvent) {
    this.selected.emit(event);
    this.parent.closeListbox();
  }
}
