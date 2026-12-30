import { CommonModule } from "@angular/common";
import {
  Component,
  ElementRef,
  booleanAttribute,
  computed,
  effect,
  signal,
  input,
  viewChild,
  viewChildren,
  ChangeDetectionStrategy,
  inject,
  linkedSignal,
  untracked,
} from "@angular/core";
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from "@angular/forms";

import { compareValues } from "@bitwarden/common/platform/misc/compare-values";
import { I18nPipe } from "@bitwarden/ui-common";

import { ButtonModule } from "../../button";
import { IconComponent } from "../../icon";
import { IconButtonModule } from "../../icon-button";
import {
  IconTileComponent,
  IconTileVariant,
  resolveIconTileColor,
  resolveIconTileVariant,
} from "../../icon-tile";
import { MenuComponent, MenuItemComponent, MenuModule, MenuTriggerForDirective } from "../../menu";
import { Option } from "../../select/option";
import { BitwardenIcon } from "../../shared/icon";
import { TypographyModule } from "../../typography";
import { BaseChipDirective } from "../shared/base-chip.directive";
import { ChipContentComponent } from "../shared/chip-content.component";
import { ChipDismissButtonComponent } from "../shared/chip-dismiss-button.component";

/**
 * An option that will be showed in the overlay menu of `ChipFilterComponent`. `iconTile` is
 * inherited from {@link Option} and takes precedence over `icon` when both are set.
 */
export type ChipFilterOption<T> = Omit<Option<T>, "icon"> & {
  /** The options that will be nested under this option */
  children?: ChipFilterOption<T>[];
  icon?: BitwardenIcon;
  iconClass?: string;
};

/**
 * `<bit-chip-filter>` is a select element that is commonly used to filter items in lists or tables.
 *
 * @deprecated Use `bit-filter-menu` (from the `filter-menu` family) instead. It's the successor:
 * built on the same chip primitives, but composable (`bit-filter-option` / `bit-filter-section`),
 * host-agnostic, and integrates with `bit-table-v2` by self-registering with its
 * `FILTER_HOST` when projected in.
 */
@Component({
  selector: "bit-chip-filter",
  templateUrl: "chip-filter.component.html",
  imports: [
    CommonModule,
    I18nPipe,
    ButtonModule,
    IconButtonModule,
    MenuModule,
    TypographyModule,
    ChipContentComponent,
    ChipDismissButtonComponent,
    IconComponent,
    IconTileComponent,
  ],
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: ChipFilterComponent,
      multi: true,
    },
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    "[class]": "classList()",
  },
  hostDirectives: [
    {
      directive: BaseChipDirective,
      inputs: ["maxWidthClass", "fullWidth"],
    },
  ],
})
export class ChipFilterComponent<T = unknown> implements ControlValueAccessor {
  readonly baseChip = inject(BaseChipDirective, { host: true });

  readonly menu = viewChild(MenuComponent);
  readonly menuItems = viewChildren(MenuItemComponent);
  readonly chipSelectButton = viewChild<ElementRef<HTMLButtonElement>>("chipSelectButton");
  readonly menuTrigger = viewChild(MenuTriggerForDirective);

  /** Text to show when there is no selected option */
  readonly placeholderText = input.required<string>();

  /** Icon to show when there is no selected option or the selected option does not have an icon */
  readonly placeholderIcon = input<BitwardenIcon>();

  /** The select options to render */
  readonly options = input.required<ChipFilterOption<T>[]>();

  /** Disables the entire chip (template input) */
  protected readonly disabledInput = input(false, {
    alias: "disabled",
    transform: booleanAttribute,
  });

  /** Disables the entire chip (programmatic control from CVA) */
  private readonly disabledState = signal(false);

  /** Combined disabled state from both input and programmatic control */
  readonly disabled = computed(() => this.disabledInput() || this.disabledState());

  /** Padding lives on the trigger button so the menu anchors to the chip's outer edges. */
  protected readonly classList = computed(() => {
    const baseClasses = "!tw-ps-0 !tw-py-0";
    const widthClasses = this.baseChip.fullWidth() ? "tw-block tw-w-full" : "tw-inline-block";
    return `${baseClasses} ${widthClasses}`;
  });

  /** Root node wrapping `options`, plus a child-to-parent map for navigating back up the tree */
  private readonly tree = computed(() => {
    const root: ChipFilterOption<T> = { children: this.options(), value: null };
    const parents = new Map<ChipFilterOption<T>, ChipFilterOption<T>>();
    const markParents = (node: ChipFilterOption<T>) =>
      node.children?.forEach((child) => {
        parents.set(child, node);
        markParents(child);
      });
    markParents(root);
    return { root, parents };
  });

  /** Stored by value so the selection survives options changes and writes that arrive before options */
  private readonly selectedValue = signal<T | null>(null);

  protected readonly selectedOption = computed(() => {
    const value = this.selectedValue();
    return value == null ? null : this.findOption(this.tree().root, value);
  });

  /** The submenu to show on open: the selected option's own children, or its siblings */
  private readonly defaultRenderedOptions = computed(() => {
    const selected = this.selectedOption();
    if (!selected) {
      return this.tree().root;
    }
    return selected.children?.length ? selected : this.getParent(selected);
  });

  /** Submenu navigation overrides this until the selection or options change */
  protected readonly renderedOptions = linkedSignal(() => this.defaultRenderedOptions());

  /**
   * The initial calculated width of the menu when it opens, which is used to
   * keep the width consistent as the user navigates through submenus
   */
  protected readonly menuWidth = signal<number | null>(null);

  protected readonly label = computed(() => this.selectedOption()?.label || this.placeholderText());

  protected readonly icon = computed(() => {
    const selected = this.selectedOption();
    return selected?.icon ?? selected?.iconTile?.icon ?? this.placeholderIcon();
  });

  constructor() {
    this.baseChip.variant.set("filter");
    this.baseChip.hasTrailingIcon.set(true);

    effect(() => {
      this.baseChip.disabledState.set(this.disabled());
    });

    effect(() => {
      this.baseChip.selectedState.set(!!this.selectedOption());
    });

    effect(() => {
      const items = this.menuItems();
      const currentMenu = this.menu();
      const trigger = this.menuTrigger();
      // `isOpen` is read untracked so we only refocus on submenu navigation, not on open/close.
      if (items.length > 0 && untracked(() => trigger?.isOpen())) {
        currentMenu?.keyManager()?.setFirstItemActive();
      }
    });
  }

  protected tileVariant(option: ChipFilterOption<T>): IconTileVariant {
    return resolveIconTileVariant(option.iconTile, option.disabled);
  }

  protected tileColor(option: ChipFilterOption<T>): string | undefined {
    return resolveIconTileColor(option.iconTile, option.disabled);
  }

  protected handleMenuClosed(): void {
    this.renderedOptions.set(this.defaultRenderedOptions());
    // reset menu width so that it can be recalculated upon open
    this.menuWidth.set(null);
  }

  protected selectOption(option: ChipFilterOption<T>, _event: MouseEvent) {
    this.selectedValue.set(option.value);
    this.onChange(option);
  }

  protected viewOption(option: ChipFilterOption<T>, event: MouseEvent) {
    this.renderedOptions.set(option);

    /** We don't want the menu to close */
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  /** Click handler for the X button */
  protected clear() {
    this.selectedValue.set(null);
    this.onChange(null);
  }

  /** Depth-first search for the option whose value matches */
  private findOption(tree: ChipFilterOption<T>, value: T): ChipFilterOption<T> | null {
    let result = null;
    if (tree.value !== null && compareValues(tree.value, value)) {
      return tree;
    }

    if (Array.isArray(tree.children) && tree.children.length > 0) {
      tree.children.some((node) => {
        result = this.findOption(node, value);
        return result;
      });
    }
    return result;
  }

  protected getParent(option: ChipFilterOption<T>): ChipFilterOption<T> | undefined {
    return this.tree().parents.get(option);
  }

  /**
   * Calculate the width of the menu based on whichever is larger, the chip select width or the width of
   * the initially rendered options
   */
  protected setMenuWidth() {
    const chipWidth = this.chipSelectButton()?.nativeElement?.getBoundingClientRect()?.width ?? 0;

    const firstMenuItemWidth =
      this.menu()?.menuItems().at(0)?.elementRef?.nativeElement?.getBoundingClientRect()?.width ??
      0;

    this.menuWidth.set(Math.max(chipWidth, firstMenuItemWidth));
  }

  private readonly notifyOnChange = signal<((value: T | null) => void) | undefined>(undefined);
  private readonly notifyOnTouched = signal<(() => void) | undefined>(undefined);

  /** Implemented as part of NG_VALUE_ACCESSOR */
  writeValue(obj: T): void {
    this.selectedValue.set(obj);
  }

  /** Implemented as part of NG_VALUE_ACCESSOR */
  registerOnChange(fn: (value: T | null) => void): void {
    this.notifyOnChange.set(fn);
  }

  /** Implemented as part of NG_VALUE_ACCESSOR */
  registerOnTouched(fn: any): void {
    this.notifyOnTouched.set(fn);
  }

  /** Implemented as part of NG_VALUE_ACCESSOR */
  setDisabledState(isDisabled: boolean): void {
    this.disabledState.set(isDisabled);
  }

  protected onChange(option: ChipFilterOption<T> | null) {
    this.notifyOnChange()?.(option?.value ?? null);
  }

  protected onBlur() {
    this.notifyOnTouched()?.();
  }
}
