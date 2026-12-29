import { NgTemplateOutlet } from "@angular/common";
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  OnInit,
  TemplateRef,
  booleanAttribute,
  computed,
  contentChildren,
  effect,
  forwardRef,
  inject,
  input,
  signal,
  viewChild,
} from "@angular/core";
import { FormsModule } from "@angular/forms";

import { I18nPipe } from "@bitwarden/ui-common";

import { BerryComponent } from "../berry/berry.component";
import { ButtonModule } from "../button";
import { BaseChipDirective } from "../chips/shared/base-chip.directive";
import { ChipContentComponent } from "../chips/shared/chip-content.component";
import { ChipDismissButtonComponent } from "../chips/shared/chip-dismiss-button.component";
import { IconComponent } from "../icon";
import {
  IconTileComponent,
  IconTileVariant,
  resolveIconTileColor,
  resolveIconTileVariant,
} from "../icon-tile";
import { MenuCloseDirective } from "../menu/menu-close.directive";
import { MenuDividerComponent } from "../menu/menu-divider.component";
import { MenuTriggerForDirective } from "../menu/menu-trigger-for.directive";
import { MenuComponent } from "../menu/menu.component";
import { OverflowItemDirective } from "../overflow-list";
import { radioInputClasses } from "../radio-button";
import { SearchComponent } from "../search/search.component";
import { BitwardenIcon } from "../shared/icon";
import { TooltipDirective } from "../tooltip";
import { TypographyModule } from "../typography";
import { focusAfterRender } from "../utils/focus-after-render";

import { FilterOptionNode } from "./filter-option.component";
import { FilterSectionComponent } from "./filter-section.component";
import {
  FILTER_CONTROL,
  FILTER_ENTRY,
  FILTER_GROUP,
  FILTER_HOST,
  FILTER_POPOVER_ANCHOR,
  FILTER_PRESENTER,
  FILTER_TREE_OWNER,
  FilterControl,
  FilterEntry,
  FilterOptionRow,
  FilterRow,
  FilterGroup,
  FilterPresenter,
  FilterSelection,
  FilterSelectionGroup,
  FilterTreeNode,
  FilterTreeOwner,
  buildDataEntries,
  createFilterOptionOpenState,
  flattenFilterOptions,
} from "./filter-tokens";
import { FilterTreeComponent, filterOptionRowCompactClasses } from "./filter-tree.component";

/** Show the in-menu search once the menu has more than this many options. */
const SEARCH_THRESHOLD = 10;

/** Source of unique radio-group names — see {@link FilterMenuComponent.radioName}. */
let nextRadioGroupId = 0;

/**
 * Flag each node's group boundaries, in place. A group is a section with its descendants,
 * or a run of loose top-level rows; a divider ends the run it follows. Walks `entries`
 * rather than the nodes, since a divider produces no node of its own.
 */
function markGroups(nodes: FilterTreeNode[], entries: readonly FilterEntry[]): void {
  // Nodes are depth-first, so the top-level rows sit at the `level === 1` indices in the
  // same order as the entries that produced them.
  const topLevel = nodes.reduce<number[]>((indices, node, index) => {
    if (node.level === 1) {
      indices.push(index);
    }
    return indices;
  }, []);

  let cursor = 0;
  let breakBefore = true;
  let afterSection = false;
  let afterDivider = false;
  for (const entry of entries) {
    if (entry.kind === "divider") {
      afterDivider = true;
      continue;
    }
    const section = entry.kind === "section";
    const index = topLevel[cursor++];
    if (index == null) {
      continue;
    }
    if (section || afterSection || afterDivider) {
      breakBefore = true;
    }
    if (breakBefore) {
      nodes[index].groupStart = true;
      // Only when a row precedes it: a search can hide everything above a divider, and a
      // rule above the first result divides nothing.
      nodes[index].dividerBefore = afterDivider && index > 0;
      if (index > 0) {
        nodes[index - 1].groupEnd = true;
      }
    }
    breakBefore = false;
    afterSection = section;
    afterDivider = false;
  }

  if (nodes.length > 0) {
    nodes[nodes.length - 1].groupEnd = true;
  }
}

/**
 * Sentinel value for the auto-injected "All" option on a single-select chip:
 * selecting it clears the chip, and it reads as selected while nothing else is.
 */
const CLEAR_FILTER = Symbol("clear-filter");

/**
 * A filter chip with a popover menu of `bit-filter-option`s. Single-select by
 * default; set `multiple` for a checkbox-style multi-select.
 *
 * @example
 * ```html
 * <bit-filter-menu key="type" placeholderText="Type" unsetLabel="All">
 *   <bit-filter-option [value]="'login'">Login</bit-filter-option>
 * </bit-filter-menu>
 * ```
 */
@Component({
  selector: "bit-filter-menu",
  templateUrl: "./filter-menu.component.html",
  imports: [
    BerryComponent,
    ChipContentComponent,
    ChipDismissButtonComponent,
    MenuComponent,
    MenuCloseDirective,
    MenuDividerComponent,
    MenuTriggerForDirective,
    SearchComponent,
    ButtonModule,
    FormsModule,
    I18nPipe,
    NgTemplateOutlet,
    IconComponent,
    FilterTreeComponent,
    IconTileComponent,
    TooltipDirective,
    TypographyModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // Trigger carries the padding, and -tw-my-px over the border, so the menu anchors to the
  // chip's outer edges.
  host: {
    class: "!tw-ps-0 !tw-py-0",
    "[class]": "hostClasses()",
  },
  providers: [
    { provide: FILTER_GROUP, useExisting: forwardRef(() => FilterMenuComponent) },
    { provide: FILTER_TREE_OWNER, useExisting: forwardRef(() => FilterMenuComponent) },
    { provide: FILTER_CONTROL, useExisting: forwardRef(() => FilterMenuComponent) },
    { provide: FILTER_PRESENTER, useExisting: forwardRef(() => FilterMenuComponent) },
  ],
  hostDirectives: [
    { directive: BaseChipDirective, inputs: ["disabled", "size", "fullWidth", "maxWidthClass"] },
    // Lets a `bitOverflowList` ancestor measure the chip; inert with no such ancestor.
    OverflowItemDirective,
  ],
})
export class FilterMenuComponent
  implements FilterGroup, FilterControl, FilterPresenter, FilterTreeOwner, OnInit
{
  /** The chip's key — the property its value occupies in the host's `filterValues`. */
  readonly key = input.required<string>();

  /** The chip's base label, e.g. "Type" — always shown as the prefix. */
  readonly placeholderText = input.required<string>();

  /**
   * Label shown after the prefix while inactive, e.g. "All" → "Type: All". Omit
   * to show just the prefix when nothing is selected.
   */
  readonly unsetLabel = input<string>();

  /** Multi-select (checkbox) when `true`; single-select (radio) when omitted. */
  readonly multiple = input(false, { transform: booleanAttribute });

  /**
   * A data-driven option tree — renders the full nested structure without any
   * `bit-filter-option` markup in the consumer's template. When set (non-empty), it takes
   * precedence over any projected `bit-filter-option` content, which is otherwise ignored —
   * set a node's `dividerBefore` for a pinned row that needs to stand apart from the rest of
   * the tree, rather than projecting a divider.
   */
  readonly options = input<FilterOptionNode<unknown>[]>([]);

  /**
   * Tooltip text to explain why the chip is disabled. The chip carries no tooltip otherwise, so
   * this is the only one it shows, and only while {@link disabled} is true. Pass an
   * already-localized string.
   */
  readonly disabledTooltip = input("");

  /** Leading icon, shown on the chip and beside the filter's row in the responsive dialog. */
  readonly icon = input<BitwardenIcon>();

  /**
   * `chip` is the compact, removable chip. `button` is a labeled dropdown button that always
   * shows {@link placeholderText} and looks the same with or without a selection; its popover is a
   * card under the button that applies a pick and closes. While there is a selection its footer
   * shows the selected count and Clear (multi-select) or a "Clear selection" button (single-select).
   */
  readonly appearance = input<"chip" | "button">("chip");

  /**
   * Shows the in-menu search however few options there are, or hides it however many with
   * `false`. Without it, the search shows once the menu has more than ten options.
   */
  readonly searchable = input<boolean | undefined, boolean | string | undefined>(undefined, {
    transform: (value) => (value === undefined ? undefined : booleanAttribute(value)),
  });

  /**
   * Renders only the options in view, for a list long enough to be slow to open — a few
   * hundred options or more. `multiple` only: a single-select chip ignores it.
   */
  readonly virtualized = input(false, { transform: booleanAttribute });

  /**
   * Shows the item count beside each option. Turn it off for a short, flat list whose rows read
   * fine without one.
   */
  readonly showCounts = input(true, { transform: booleanAttribute });

  protected readonly isButton = computed(() => this.appearance() === "button");

  // The chip directive's chrome is overridden so the inner button draws the control.
  // Button appearance: the host may grow only up to its natural width (max-content), so buttons sit
  // left aligned with no stretched gaps. Its basis is a small floor, which is what a wrapping row
  // measures: all of them fit on one line while truncated labels can still make room, and the row
  // wraps only once even that no longer fits.
  protected readonly hostClasses = computed(() =>
    this.isButton()
      ? "tw-min-w-0 tw-shrink tw-grow tw-basis-24 !tw-flex !tw-max-w-max !tw-rounded-none !tw-border-0 !tw-bg-transparent !tw-p-0 !tw-shadow-none"
      : "",
  );

  protected readonly baseChip = inject(BaseChipDirective, { host: true });

  protected readonly triggerPaddingClass = computed(() =>
    this.baseChip.size() === "small" ? "tw-ps-1.5 tw-py-0.5" : "tw-ps-2 tw-py-1",
  );

  /** The filterable surface this chip is projected into, if any. */
  private readonly filterHost = inject(FILTER_HOST, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  private readonly popoverAnchor = inject(FILTER_POPOVER_ANCHOR, { optional: true });

  protected readonly anchor = computed(() => this.popoverAnchor?.());

  /** The selection: a single value (single-select) or an array (multi-select). */
  private readonly _value = signal<unknown>(undefined);

  /**
   * A multi-select chip's selected values as a set, so checking whether a value is selected
   * takes the same time however many are.
   *
   * Avoids: checking against the selection array. Every option checks on each change, and a
   * parent checks its whole subtree, so searching the array each time would cost the number of
   * options times the number selected.
   */
  private readonly selectedValues = computed<ReadonlySet<unknown>>(() => {
    const value = this._value();
    return new Set(this.multiple() && Array.isArray(value) ? value : []);
  });

  /** In-menu search term; options self-hide when their label doesn't match. */
  private readonly _searchTerm = signal("");
  readonly searchTerm = this._searchTerm.asReadonly();

  /** Top-level entries from projected content — options, sections, and dividers. */
  private readonly _contentEntries = contentChildren(FILTER_ENTRY);

  /** Persists each data-driven row's expanded state across rebuilds of {@link _dataEntries}. */
  private readonly _openState = createFilterOptionOpenState();

  /** Top-level entries built from {@link options} — plain data, never stamped as components. */
  private readonly _dataEntries = computed<readonly FilterEntry[]>(() =>
    buildDataEntries(this.options(), this._openState),
  );

  /** All top-level entries, prioritizing data-driven options over projected content. */
  protected readonly entries = computed(() => {
    if (this._dataEntries().length > 0) {
      return this._dataEntries();
    }
    return this._contentEntries();
  });

  /** Every option (including those nested in sections) — for the summary, search, and threshold. */
  private readonly allOptions = computed(() => {
    const topLevelOptions = this.entries().flatMap((entry): FilterOptionRow[] => {
      if (entry.kind === "option") {
        return [entry as FilterOptionRow];
      }
      if (entry.kind === "section") {
        return [...(entry as FilterSectionComponent).children()];
      }
      return [];
    });
    return flattenFilterOptions(topLevelOptions);
  });

  /**
   * The selected options, e.g. `[{ value: "login", label: "Login" }]`. Eager (options always
   * exist), so it's never stale. Each label is paired with its value so {@link deselect} can
   * remove one selection.
   */
  private readonly selected = signal<FilterSelection[]>([]);

  protected readonly optionRowClasses = filterOptionRowCompactClasses;

  /** Shared `name` so a menu's radios form one group; unique per chip so menus don't merge. */
  protected readonly radioName = `bit-filter-menu-${nextRadioGroupId++}`;

  /** The chip's value, read by the host bridge. */
  readonly value = computed<unknown>(() => this._value());

  /** @see FilterControl.clearedValue */
  readonly clearedValue = computed<unknown>(() => (this.multiple() ? [] : null));

  /** Whether the chip has a selection. */
  readonly active = computed(() => {
    const value = this._value();
    return this.multiple() ? Array.isArray(value) && value.length > 0 : value != null;
  });

  /** The chip's display label: `prefix`, `prefix: unsetLabel`, or (single-select) `prefix: selected`. */
  protected readonly displayLabel = computed(() => {
    const prefix = this.placeholderText();
    // Single-select reflects the selected value in the label; multi-select doesn't.
    if (!this.multiple() && this.selected().length > 0) {
      return `${prefix}: ${this.summary()}`;
    }
    if (this.active()) {
      return prefix;
    }
    const unsetLabel = this.unsetLabel();
    return unsetLabel ? `${prefix}: ${unsetLabel}` : prefix;
  });

  /** Whether a {@link disabledTooltip} is in play, i.e. the chip is disabled and has a reason. */
  protected readonly showDisabledReason = computed(
    () => this.disabled() && this.disabledTooltip().length > 0,
  );

  /**
   * The trigger's tooltip: the disabled reason, and nothing otherwise. The label is already the
   * trigger's accessible name, so it gets no tooltip of its own.
   */
  protected readonly triggerTooltip = computed(() =>
    this.showDisabledReason() ? this.disabledTooltip() : "",
  );

  /** Live count of selected options (`multiple` only). Source for the committed berry value. */
  protected readonly selectedCount = computed(() => {
    const value = this._value();
    return this.multiple() && Array.isArray(value) ? value.length : 0;
  });

  /**
   * Snapshotted from {@link selectedCount} on menu close, so the chip's width doesn't
   * shift while the user toggles options.
   */
  protected readonly committedCount = signal(0);

  // `bitRadio` itself can't be used here: it drives `checked` and `name` from a form
  // control group this row doesn't have. Its classes are the same definition.
  protected readonly radioInputClasses = radioInputClasses;

  /** Sentinel value bound to the single-select "All" option; selecting it clears the chip. */
  protected readonly clearValue = CLEAR_FILTER;

  /** @see FilterPresenter.label — the chip's prefix, e.g. "Type". */
  readonly label = this.placeholderText;

  /** @see FilterPresenter.summary — the selected option labels, e.g. "Login". */
  readonly summary = computed(() =>
    this.selected()
      .map((selection) => selection.label)
      .join(", "),
  );

  /** @see FilterPresenter.selections */
  readonly selections = this.selected.asReadonly();

  readonly groupedSelections = computed<readonly FilterSelectionGroup[]>(() => {
    const isSelected = this.selectionTest();
    const roots = this.entries().flatMap((entry): readonly FilterOptionRow[] =>
      entry.kind === "section"
        ? (entry as FilterSectionComponent).children()
        : entry.kind === "option"
          ? [entry as FilterOptionRow]
          : [],
    );
    const groups: FilterSelectionGroup[] = [];
    const walk = (option: FilterOptionRow) => {
      const children = option.children();
      if (children.length > 0 && this.optionSelected(option)) {
        groups.push({
          values: this.subtreeValues(option),
          label: option.label(),
          qualifier: option.qualifier(),
        });
        return;
      }
      const own = this.optionValue(option);
      if (own && isSelected(own.value)) {
        groups.push({
          values: [own.value],
          label: option.label(),
          qualifier: option.qualifier(),
        });
      }
      children.forEach(walk);
    };
    roots.forEach(walk);
    return groups;
  });

  protected readonly groupCount = computed(() => this.groupedSelections().length);

  /**
   * The menu body as a template, so the popover and the dialog's drill-in stamp the
   * same options.
   */
  readonly optionsTemplate = viewChild<TemplateRef<unknown>>("optionsBody");

  /** Whether any option has children — nesting requires `multiple`. */
  protected readonly hasNesting = computed(() => this.allOptions().some((o) => o.expandable()));

  /** Whether to show the in-menu search box: opted in, or enough options to warrant it. */
  protected readonly showSearch = computed(
    () => this.searchable() ?? this.allOptions().length > SEARCH_THRESHOLD,
  );

  /**
   * Width in px of the button-style popover. A flat list is narrow; a searchable or nested one needs
   * room for the search field, the carets and right-aligned counts.
   */
  protected readonly popoverWidth = computed(() =>
    this.showSearch() || this.hasNesting() ? 300 : 230,
  );

  /**
   * How many options the running search matched, or `undefined` when no search is running. Shown
   * above the list, which is where the spec puts it.
   */
  protected readonly resultCount = computed(() => {
    if (this._searchTerm().trim() === "") {
      return undefined;
    }
    const matches = this.allOptions().filter((option) => this.rowVisible(option)).length;
    // No count at zero: the "no results" state below already names the term.
    return matches === 0 ? undefined : matches;
  });

  /** A search term is entered but no option matches — show a "no results" message. */
  protected readonly noResults = computed(() => {
    if (this._searchTerm().trim() === "") {
      return false;
    }
    const options = this.allOptions();
    return options.length > 0 && options.every((o) => !this.rowVisible(o));
  });

  protected readonly disabled = computed(() => this.baseChip.disabled());

  // `read` is explicit: the chip-appearance button also hosts `bit-chip-content`.
  private readonly chipTriggerEl = viewChild("chipTrigger", { read: ElementRef<HTMLElement> });
  private readonly menuTriggerDirective = viewChild(MenuTriggerForDirective);
  private readonly menuRef = viewChild(MenuComponent);

  readonly triggerElement = computed<ElementRef<HTMLElement> | undefined>(() =>
    this.chipTriggerEl(),
  );

  protected readonly menuOpen = computed(() => this.menuTriggerDirective()?.isOpen() ?? false);

  dimmed(row: FilterRow): boolean {
    if (!this.isButton() || row.kind !== "option") {
      return false;
    }
    const option = row as FilterOptionRow;
    return this.optionCounts().get(option) === 0 && !this.optionSelected(option);
  }
  private readonly injector = inject(Injector);

  /**
   * The count shown on each option row, keyed by the option: its explicit `count` if
   * set, else the host's count for this chip's `key`. In `multiple` mode the count uses the
   * option's full subtree of values so a parent row reflects the same item set its click selects.
   */
  readonly optionCounts = computed(() => {
    const counts = new Map<FilterOptionRow, number | undefined>();
    if (!this.showCounts()) {
      return counts;
    }
    const hostCounts = this.hostCounts().options;
    for (const option of this.allOptions()) {
      counts.set(option, option.count() ?? hostCounts.get(option));
    }
    return counts;
  });

  /** The "All" row's count: rows matching the other active filters, since it pins no value. */
  protected readonly unsetCount = computed(() => this.hostCounts().unset);

  /**
   * The host's counts for the "All" row and for every option without an explicit `count`, from
   * one host call so the host can count them all in one pass.
   */
  private readonly hostCounts = computed(() => {
    const multiple = this.multiple();
    const options: FilterOptionRow[] = [];
    // `null` pins nothing: the "All" row, which only a single-select chip shows.
    const pinned: unknown[] = multiple ? [] : [null];
    const firstOption = pinned.length;
    for (const option of this.allOptions()) {
      if (option.count() != null) {
        continue;
      }
      const resolved = this.optionValue(option);
      if (!resolved) {
        continue;
      }
      options.push(option);
      pinned.push(multiple ? this.subtreeValues(option) : resolved.value);
    }
    const counts = this.filterHost?.optionCounts?.(this.key(), pinned);
    return {
      unset: multiple ? undefined : counts?.[0],
      options: new Map(options.map((option, index) => [option, counts?.[firstOption + index]])),
    };
  });

  /**
   * An option can appear in {@link allOptions} a tick before Angular binds its required
   * `value`. Reading the input still registers a signal dependency even though it throws,
   * so the caller re-runs once the value resolves.
   */
  private optionValue(option: FilterOptionRow): { value: unknown } | undefined {
    try {
      return { value: option.value() };
    } catch {
      return undefined;
    }
  }

  constructor() {
    // The base chip defaults to `primary`, which it only draws while selected.
    this.baseChip.variant.set("subtle");
    effect(() => {
      if (!this.multiple() && this.hasNesting()) {
        throw new Error(
          "bit-filter-menu: nested `bit-filter-option`s require `multiple`. A single-select chip " +
            "holds one value, so a parent could never draw as selected.",
        );
      }
    });
    effect(() => {
      const options = this.allOptions();
      if (options.length === 0) {
        return;
      }
      const isSelected = this.selectionTest();
      const selected: FilterSelection[] = [];
      for (const option of options) {
        const resolved = this.optionValue(option);
        if (resolved && isSelected(resolved.value)) {
          selected.push({
            value: resolved.value,
            label: option.label(),
            qualifier: option.qualifier(),
          });
        }
      }
      this.selected.set(selected);
    });
    effect(() => this.baseChip.selectedState.set(this.active()));
    // Tighter trailing padding while the dismiss button shows.
    effect(() => this.baseChip.hasTrailingIcon.set(this.active()));
    // Otherwise only committed on menu close, leaving a stale berry on the chip.
    effect(() => {
      if (!this.active()) {
        this.committedCount.set(0);
      }
    });
  }

  ngOnInit(): void {
    // Register with the host (if any) once inputs like `key` have resolved, not in
    // the constructor: the host seeds initial filters off `key`, which isn't set
    // yet at construction. Inert when there's no host (used outside a table).
    const host = this.filterHost;
    if (!host) {
      return;
    }
    host.registerFilter(this);
    this.destroyRef.onDestroy(() => host.unregisterFilter(this));
  }

  protected tileVariant(option: FilterOptionRow): IconTileVariant {
    return resolveIconTileVariant(option.iconTile(), option.disabled());
  }

  protected tileColor(option: FilterOptionRow): string | undefined {
    return resolveIconTileColor(option.iconTile(), option.disabled());
  }

  /** Narrows an entry to a section for the template (else `null`). */
  protected asSection(entry: FilterEntry): FilterSectionComponent | null {
    return entry.kind === "section" ? (entry as FilterSectionComponent) : null;
  }

  /** Narrows an entry to a loose option for the template (else `null`). */
  protected asOption(entry: FilterEntry): FilterOptionRow | null {
    return entry.kind === "option" ? (entry as FilterOptionRow) : null;
  }

  /**
   * The rows a running search leaves visible, or `null` with no search, when every row is.
   * A parent stays visible when a child matches; a section has no label of its own to match.
   *
   * Worked out in one pass over the whole tree, so each row's label and children are read once
   * however many places ask whether a row is visible.
   *
   * Avoids: working out visibility row by row. That would read a parent's subtree again for
   * every ancestor and every caller, and re-reading a signal inside one `computed` or view
   * costs more the more signals it has already read.
   */
  private readonly visibleRows = computed<ReadonlySet<FilterRow> | null>(() => {
    const term = this._searchTerm().trim().toLowerCase();
    if (term === "") {
      return null;
    }
    const visible = new Set<FilterRow>();
    const visit = (row: FilterRow): boolean => {
      // Every child is visited, matched or not: each needs its own answer.
      let shown = false;
      for (const child of row.children()) {
        shown = visit(child) || shown;
      }
      shown ||= row.kind !== "section" && row.label().toLowerCase().includes(term);
      if (shown) {
        visible.add(row);
      }
      return shown;
    };
    for (const entry of this.entries()) {
      if (entry.kind !== "divider") {
        visit(entry as FilterRow);
      }
    }
    return visible;
  });

  /** Whether a row is shown. A section with no options never is, searching or not. */
  protected rowVisible(row: FilterRow): boolean {
    const visible = this.visibleRows();
    if (visible === null) {
      return row.kind !== "section" || row.children().length > 0;
    }
    return visible.has(row);
  }

  /**
   * Whether a divider in the flat branch earns its rule: the runs on either side of it,
   * up to the neighbouring dividers, must each still hold a visible row. Without this a
   * search can strand a rule at the top or bottom of the list, or leave two adjacent when
   * the run between them is filtered out.
   */
  protected dividerVisible(index: number): boolean {
    const entries = this.entries();
    const runHasRow = (from: number, step: number): boolean => {
      for (let i = from; i >= 0 && i < entries.length; i += step) {
        const entry = entries[i];
        if (entry.kind === "divider") {
          return false;
        }
        if (this.rowVisible(entry as FilterRow)) {
          return true;
        }
      }
      return false;
    };
    return runHasRow(index - 1, -1) && runHasRow(index + 1, 1);
  }

  /** A row's own state, or forced open while searching so matches aren't buried. */
  protected rowExpanded(row: FilterRow): boolean {
    return this._searchTerm().trim() !== "" || row.open();
  }

  /** How many of a section's options are selected, nesting included — the header berry. */
  sectionSelectedCount(section: FilterSectionComponent): number {
    const selected = this.selectionTest();
    return section.allOptions().filter((option) => {
      const resolved = this.optionValue(option);
      return resolved != null && selected(resolved.value);
    }).length;
  }

  /** Whether anything in this run of options, at any depth, can expand. */
  private groupExpands(options: readonly FilterOptionRow[]): boolean {
    return options.some((option) => option.expandable() || this.groupExpands(option.children()));
  }

  /** The multi-select rows, flattened in document order, each carrying its own level. */
  protected readonly treeNodes = computed<FilterTreeNode[]>(() => {
    const nodes: FilterTreeNode[] = [];
    const push = (
      rows: readonly FilterRow[],
      level: number,
      indent: number,
      parent: number | null,
      reserveExpander: boolean,
    ) => {
      const visible = rows.filter((row) => this.rowVisible(row));
      visible.forEach((row, index) => {
        const expanded = this.rowExpanded(row);
        const self = nodes.length;
        nodes.push({
          row,
          parent,
          expanded,
          level,
          indent,
          setsize: visible.length,
          posinset: index + 1,
          reserveExpander,
          dividerBefore: false,
          groupStart: false,
          groupEnd: false,
        });
        // Children, not `expandable()`: a non-collapsible section still shows its options.
        if (expanded && row.children().length > 0) {
          // A section is its own group: it reserves only if something inside it expands.
          const children = row.children();
          const section = row.kind === "section";
          const reserve = section ? this.groupExpands(children) : reserveExpander;
          // A section heads its group rather than parenting a row, so its options hold the
          // section's own indent instead of stepping in from it.
          push(children, level + 1, section ? indent : indent + 1, self, reserve);
        }
      });
    };

    // Dividers aren't rows, so they're held back for the group pass below.
    const entries = this.entries().filter(
      (entry) => entry.kind === "divider" || this.rowVisible(entry as FilterRow),
    );
    const rows = entries.filter((entry) => entry.kind !== "divider") as FilterRow[];
    // Top-level rows align with each other: anything expandable on that line means every
    // row on it reserves the column.
    push(
      rows,
      1,
      1,
      null,
      rows.some((row) => row.expandable()),
    );
    markGroups(nodes, entries);
    return nodes;
  });

  /** The rendered tree, for handing focus back to its rows. */
  private readonly tree = viewChild(FilterTreeComponent);

  /** A section header isn't selectable; only options carry a checked state. */
  rowChecked(row: FilterRow): "true" | "false" | "mixed" | null {
    if (row.kind === "section") {
      return null;
    }
    const values = this.subtreeValues(row as FilterOptionRow);
    const selected = values.filter(this.selectionTest()).length;
    if (selected === 0) {
      return "false";
    }
    return selected === values.length ? "true" : "mixed";
  }

  /** Section headers aren't selectable, so they expand instead. */
  activateNode(node: FilterTreeNode): void {
    if (node.row.kind === "option") {
      this.toggleOption(node.row as FilterOptionRow);
    } else {
      node.row.toggleExpanded();
    }
  }

  /**
   * Every option's own value followed by those of everything beneath it, worked out in one pass
   * over the tree so each option's children are read once.
   *
   * Avoids: walking a subtree each time its values are wanted. That would read each option's
   * children again for every ancestor and every caller, with the cost described on
   * {@link visibleRows}.
   */
  private readonly subtrees = computed(() => {
    const subtrees = new Map<FilterOptionRow, readonly unknown[]>();
    const visit = (option: FilterOptionRow): readonly unknown[] => {
      const own = this.optionValue(option);
      const values = own ? [own.value] : [];
      for (const child of option.children()) {
        for (const value of visit(child)) {
          values.push(value);
        }
      }
      subtrees.set(option, values);
      return values;
    };
    for (const entry of this.entries()) {
      if (entry.kind === "option") {
        visit(entry as FilterOptionRow);
      } else if (entry.kind === "section") {
        (entry as FilterSectionComponent).children().forEach(visit);
      }
    }
    return subtrees;
  });

  private subtreeValues(option: FilterOptionRow): readonly unknown[] {
    return this.subtrees().get(option) ?? [];
  }

  /** Whether a row draws selected: a leaf's own value, or a parent's whole subtree. */
  protected optionSelected(option: FilterOptionRow): boolean {
    const values = this.subtreeValues(option);
    return values.length > 0 && values.every(this.selectionTest());
  }

  /** Selecting a row selects everything beneath it; clearing it clears the same set. */
  protected toggleOption(option: FilterOptionRow): void {
    this.applyOption(option);
    this.closeAfterSelect();
  }

  /**
   * A button-style menu applies a pick and closes at once; reopening lets the user pick another.
   * Expanding a folder, collapsing an organization and searching never reach this, so they keep
   * the menu open. Closing emits the menu's own `closed`, which also returns focus to the trigger.
   */
  protected closeAfterSelect(): void {
    if (this.isButton() && this.menuOpen()) {
      this.menuRef()?.closed.emit();
    }
  }

  protected selectAll(): void {
    this.toggle(CLEAR_FILTER);
    this.closeAfterSelect();
  }

  private applyOption(option: FilterOptionRow): void {
    const values = this.subtreeValues(option);
    if (!this.multiple() || values.length <= 1) {
      this.toggle(values[0]);
      return;
    }
    const current = Array.isArray(this._value()) ? (this._value() as unknown[]) : [];
    const selected = this.selectedValues();
    const selectAll = !values.every((value) => selected.has(value));
    if (selectAll) {
      this._value.set([...current, ...values.filter((value) => !selected.has(value))]);
    } else {
      const cleared = new Set(values);
      this._value.set(current.filter((value) => !cleared.has(value)));
    }
  }

  isSelected(value: unknown): boolean {
    // The "All" option reads as selected exactly while the chip has no selection.
    if (value === CLEAR_FILTER) {
      return !this.active();
    }
    return this.selectionTest()(value);
  }

  /**
   * Returns a test for whether a value is selected. The selection is read once, when this is
   * called, and the returned test reads no signals. Use it to test many values in a row.
   *
   * Avoids: reading the selection again for each value. That is a repeated signal read, which
   * would get slower the more signals the caller has read in between: a parent's whole subtree,
   * in the worst case.
   */
  private selectionTest(): (value: unknown) => boolean {
    if (this.multiple()) {
      const selected = this.selectedValues();
      return (value) => selected.has(value);
    }
    const current = this._value();
    return (value) => current === value;
  }

  toggle(value: unknown): void {
    // Selecting "All" clears the chip rather than setting a value.
    if (value === CLEAR_FILTER) {
      this.clear();
      return;
    }
    if (this.multiple()) {
      const current = Array.isArray(this._value()) ? (this._value() as unknown[]) : [];
      this._value.set(
        current.includes(value) ? current.filter((v) => v !== value) : [...current, value],
      );
    } else {
      this._value.set(value);
    }
  }

  setSearchTerm(term: string): void {
    this._searchTerm.set(term);
  }

  /**
   * The no-results state unmounts with the term, taking this button with it, so focus
   * returns to the search field. Found from the button rather than a view query: the
   * responsive dialog stamps this template too, and a view query only sees the chip's copy.
   */
  protected clearSearch(event: Event): void {
    const surface = (event.currentTarget as HTMLElement).closest("[role=dialog]");
    this.setSearchTerm("");
    focusAfterRender(this.injector, () =>
      surface?.querySelector<HTMLElement>("[data-filter-search] input"),
    );
  }

  /** Resets the search and commits the selected count to the berry when the menu closes. */
  protected onMenuClosed(): void {
    this.setSearchTerm("");
    this.committedCount.set(this.selectedCount());
  }

  /** Sets the chip's value — used to seed initial filters. */
  setValue(value: unknown): void {
    // A multi-select chip decoded from a single URL param arrives as a scalar;
    // wrap it so active() and isSelected() can treat it uniformly as an array.
    const normalized = this.multiple() && !Array.isArray(value) && value != null ? [value] : value;
    this._value.set(normalized);
    this.committedCount.set(this.selectedCount());
  }

  /**
   * Clearing from the menu's footer removes that button, so hand focus back to the
   * option list rather than letting it fall to the document body.
   */
  protected clearFromMenu(event: Event): void {
    const surface = (event.currentTarget as HTMLElement).closest<HTMLElement>("[role=dialog]");
    this.clear();
    focusAfterRender(this.injector, () => {
      if (this.tree()?.focusActiveRow()) {
        return null;
      }
      // A search matching nothing leaves no row to return to, so fall back to the field that
      // produced the empty list, then to the surface itself.
      return surface?.querySelector<HTMLElement>("[data-filter-search] input") ?? surface;
    });
  }

  /** Likewise for the chip's dismiss button — focus returns to the chip itself. */
  protected clearFromChip(): void {
    this.clear();
    focusAfterRender(this.injector, () => this.chipTriggerEl()?.nativeElement);
  }

  /**
   * @see FilterPresenter.deselect
   *
   * Removes the value rather than calling {@link toggle}, which would re-add it if the chip
   * no longer holds it.
   */
  deselect(value: unknown): void {
    if (!this.multiple()) {
      return;
    }
    const current = Array.isArray(this._value()) ? (this._value() as unknown[]) : [];
    this._value.set(current.filter((v) => v !== value));
    // The menu never closed, so commit the berry count here instead of in `onMenuClosed`.
    this.committedCount.set(this.selectedCount());
  }

  /** Clears the selection. Wired to the dismiss button, the menu's Clear footer, and the dialog. */
  clear(): void {
    this._value.set(this.clearedValue());
    this.selected.set([]);
    this.committedCount.set(0);
  }

  /** @see FilterPresenter.flip — a chip drills into its options, so there's nothing to flip. */
  flip(): void {
    /* no-op: a chip presents options on a drill-in page rather than flipping in place. */
  }
}
