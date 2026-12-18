import { ActiveDescendantKeyManager } from "@angular/cdk/a11y";
import { hasModifierKey } from "@angular/cdk/keycodes";
import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  contentChildren,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  model,
  signal,
  untracked,
  viewChild,
} from "@angular/core";
import { takeUntilDestroyed, toSignal } from "@angular/core/rxjs-interop";
import {
  ControlValueAccessor,
  FormControl,
  NG_VALUE_ACCESSOR,
  ReactiveFormsModule,
  FormsModule,
} from "@angular/forms";
import { map } from "rxjs";

import { isBrowserSafariApi } from "@bitwarden/platform";
import { I18nPipe } from "@bitwarden/ui-common";

import {
  BitFieldContainerDirective,
  FieldContainerSize,
} from "../form-field/field-container.directive";
import { IconComponent } from "../icon";
import { BitIconButtonComponent } from "../icon-button";
import { BitKbdComponent } from "../kbd";
import { DropdownPanelDirective } from "../shared/dropdown-panel.directive";
import { FocusableElement } from "../shared/focusable-element";
import { injectKeyboardShortcut } from "../utils/keyboard-shortcut";

import { SearchOptionDirective, SearchOptionParent } from "./search-option.directive";

let nextId = 0;

/**
 * Do not nest Search components inside another `<form>`, as they already contain their own standalone `<form>` element for searching.
 */
@Component({
  selector: "bit-search",
  templateUrl: "./search.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    "[class.tw-relative]": "combobox()",
    "[class.tw-block]": "combobox()",
  },
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      multi: true,
      useExisting: SearchComponent,
    },
    {
      provide: FocusableElement,
      useExisting: SearchComponent,
    },
    {
      provide: SearchOptionParent,
      useExisting: SearchComponent,
    },
  ],
  imports: [
    IconComponent,
    BitFieldContainerDirective,
    ReactiveFormsModule,
    FormsModule,
    I18nPipe,
    BitIconButtonComponent,
    BitKbdComponent,
    DropdownPanelDirective,
  ],
})
export class SearchComponent implements ControlValueAccessor, FocusableElement, SearchOptionParent {
  private readonly notifyOnChange = signal<((v: string) => void) | undefined>(undefined);
  private readonly notifyOnTouch = signal<(() => void) | undefined>(undefined);

  private readonly input = viewChild<ElementRef<HTMLInputElement>>("input");

  protected readonly id = `search-id-${nextId++}`;
  protected readonly searchText = signal<string | undefined>(undefined);
  /**
   * Written through on every external change. An `[ngModel]` binding would skip a value reverted
   * before the next render, because it matches what the binding last rendered.
   */
  protected readonly inputControl = new FormControl("", { nonNullable: true });

  /** The current search term, for hosts (e.g. `bit-table-v2`) that read it without owning the form control. */
  readonly value = this.searchText.asReadonly();
  // Use `type="text"` for Safari to improve rendering performance
  protected readonly inputType = isBrowserSafariApi() ? ("text" as const) : ("search" as const);

  readonly disabled = model<boolean>();
  readonly placeholder = input<string>();
  readonly autocomplete = input<string>();
  readonly size = input<FieldContainerSize>("base");

  /**
   * When true, enables the ⌘/Ctrl+F focus shortcut and shows shortcut hints. Esc clears the field
   * regardless. The shortcut is suppressed behind an open dialog unless this search is inside it.
   */
  readonly useKeyShortcuts = input<boolean>(false);

  /**
   * Makes the input an ARIA combobox that suggests the `bitSearchOption` elements projected into
   * this search. They show in a panel below the field while it has focus, and the arrow keys,
   * Enter and Esc move through, select and close them. Project a `slot="empty"` element to show
   * when nothing matches.
   */
  readonly combobox = input(false, { transform: booleanAttribute });

  protected readonly listboxId = `${this.id}-listbox`;
  protected readonly listboxOpen = signal(false);

  private readonly options = contentChildren(SearchOptionDirective, { descendants: true });
  private readonly keyManager = new ActiveDescendantKeyManager(
    this.options,
    inject(Injector),
  ).withWrap();
  private readonly activeOption = toSignal(
    this.keyManager.change.pipe(map(() => this.keyManager.activeItem ?? undefined)),
  );

  protected readonly expanded = computed(() => this.listboxOpen() && this.options().length > 0);
  protected readonly activeDescendant = computed(() => {
    const active = this.activeOption();
    return this.expanded() && active && this.options().includes(active) ? active.id : undefined;
  });

  constructor() {
    injectKeyboardShortcut({
      key: "f",
      code: "KeyF",
      enabled: () => this.useKeyShortcuts() && !this.disabled(),
      // Select too, so a second press replaces the term; `select()` alone isn't guaranteed to focus.
      handler: () => {
        const el = this.input()?.nativeElement;
        el?.focus();
        el?.select();
      },
    });

    this.inputControl.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((searchText) => this.onChange(searchText));

    effect(() => {
      const disabled = this.disabled();
      untracked(() =>
        disabled
          ? this.inputControl.disable({ emitEvent: false })
          : this.inputControl.enable({ emitEvent: false }),
      );
    });
  }

  getFocusTarget() {
    return this.input()?.nativeElement;
  }

  onChange(searchText: string) {
    this.searchText.set(searchText);
    this.notifyOnChange()?.(searchText);
    this.listboxOpen.set(true);
    this.keyManager.setActiveItem(-1);
  }

  /** @internal */
  closeListbox() {
    this.listboxOpen.set(false);
    this.keyManager.setActiveItem(-1);
  }

  protected handleBlur() {
    this.onTouch();
    this.closeListbox();
  }

  // Safari uses type="text", losing the native clear. Stopping propagation keeps Escape one
  // action: an enclosing overlay only closes on a second press, once there's nothing left to clear.
  protected handleInputKeydown(event: KeyboardEvent): void {
    if (this.combobox() && !event.isComposing && this.handleComboboxKeydown(event)) {
      return;
    }

    if (event.key !== "Escape" || hasModifierKey(event) || !this.searchText()) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    this.clearSearch();
  }

  /** Returns whether the key was handled. Esc closes an open list before it clears the field. */
  private handleComboboxKeydown(event: KeyboardEvent): boolean {
    if (hasModifierKey(event)) {
      return false;
    }

    switch (event.key) {
      case "ArrowDown":
      case "ArrowUp": {
        event.preventDefault();
        this.listboxOpen.set(true);
        const down = event.key === "ArrowDown";
        // From no active option, Up goes to the last one; the key manager would land one short.
        if (!this.activeDescendant()) {
          this.keyManager.setActiveItem(down ? 0 : this.options().length - 1);
        } else if (down) {
          this.keyManager.setNextItemActive();
        } else {
          this.keyManager.setPreviousItemActive();
        }
        return true;
      }
      case "Enter": {
        const active = this.activeDescendant() ? this.activeOption() : undefined;
        if (!active) {
          return false;
        }
        event.preventDefault();
        active.select(event);
        return true;
      }
      case "Escape":
        if (!this.expanded()) {
          return false;
        }
        event.preventDefault();
        event.stopPropagation();
        this.closeListbox();
        return true;
      default:
        return false;
    }
  }

  // Handle the reset button click
  clearSearch() {
    this.searchText.set("");
    this.inputControl.setValue("", { emitEvent: false });
    this.notifyOnChange()?.("");
    // Return focus to the search input since the reset button is about to be removed from the DOM
    this.input()?.nativeElement.focus();
  }

  onTouch() {
    this.notifyOnTouch()?.();
  }

  registerOnChange(fn: (v: string) => void): void {
    this.notifyOnChange.set(fn);
  }

  registerOnTouched(fn: () => void): void {
    this.notifyOnTouch.set(fn);
  }

  writeValue(searchText: string): void {
    this.searchText.set(searchText);
    this.inputControl.setValue(searchText ?? "", { emitEvent: false });
  }

  setDisabledState(isDisabled: boolean) {
    this.disabled.set(isDisabled);
  }
}
