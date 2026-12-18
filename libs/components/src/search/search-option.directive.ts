import { Highlightable } from "@angular/cdk/a11y";
import { Directive, ElementRef, inject, output, signal } from "@angular/core";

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
    class:
      "tw-cursor-pointer tw-rounded-md tw-px-3 tw-py-2 tw-text-fg-heading hover:tw-bg-bg-secondary",
    "[class.tw-bg-bg-brand-softer]": "active()",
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
