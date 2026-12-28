import { DOCUMENT, NgTemplateOutlet } from "@angular/common";
import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  Signal,
  afterRenderEffect,
  computed,
  contentChildren,
  effect,
  inject,
  input,
  model,
  signal,
  untracked,
  viewChild,
  viewChildren,
} from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";

import { I18nPipe } from "@bitwarden/ui-common";

import { BerryComponent } from "../../berry/berry.component";
import { ButtonModule } from "../../button";
import { ButtonGroupComponent, ButtonGroupOrientation } from "../../button-group";
import { ChipGroupComponent, ChipGroupItem } from "../../chips";
import { DialogRef, DialogService } from "../../dialog";
import {
  FilterDialogComponent,
  FilterDialogParams,
} from "../../filter-menu/filter-dialog.component";
import {
  FILTER_POPOVER_ANCHOR,
  FILTER_PRESENTER,
  FilterPresenter,
  groupedSelectionCount,
  selectionCount,
} from "../../filter-menu/filter-tokens";
import { IconButtonModule } from "../../icon-button";
import { CollapseOnScrollDirective } from "../../layout/collapse-on-scroll.directive";
import {
  OverflowItemDirective,
  OverflowListDirective,
  OverflowTriggerDirective,
  measureWidth,
  observedWidth,
} from "../../overflow-list";
import { focusAfterRender } from "../../utils/focus-after-render";
import { BREAKPOINTS } from "../../utils/responsive-utils";

import { TableRowRange } from "./bit-table-paginator.component";
import { BitTableV2Component } from "./table-v2.component";

let nextFilterRowId = 0;

/** The narrowest the search gets before the `slot=end` buttons move to their own row. */
const SEARCH_MIN_REM = 15;

/**
 * Toolbar for `bit-table-v2`. Project a `<bit-search>` (its own slot), filter chips,
 * and arbitrary controls via `slot="end"`. Chips register with the table directly;
 * the toolbar doesn't own filter state.
 */
@Component({
  selector: "bit-table-toolbar",
  templateUrl: "./bit-table-toolbar.component.html",
  imports: [
    I18nPipe,
    NgTemplateOutlet,
    IconButtonModule,
    BerryComponent,
    ChipGroupComponent,
    ButtonModule,
    ButtonGroupComponent,
    OverflowListDirective,
    OverflowItemDirective,
    OverflowTriggerDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: "tw-block",
    "[class]": "hostClasses()",
  },
  providers: [
    {
      provide: FILTER_POPOVER_ANCHOR,
      useFactory: () => {
        const toolbar = inject(BitTableToolbarComponent);
        return () => toolbar.filterAnchorEl()?.nativeElement;
      },
    },
  ],
})
export class BitTableToolbarComponent {
  private readonly dialogService = inject(DialogService);
  private readonly destroyRef = inject(DestroyRef);

  /**
   * Formats the rows on screen for the end of the filter row, e.g. "1–10 of 150 members", in place
   * of the default "N items" count. A function rather than a message key so the consumer owns the
   * noun and its plural forms, including the empty case (`total` 0).
   */
  readonly rangeLabel = input<(range: TableRowRange) => string>();

  /**
   * Shows the filters as a row of labeled dropdown buttons under the search field, toggled by a
   * button beside it, with the applied filters as removable chips beneath. Project
   * `bit-filter-menu appearance="button"` filters. Replaces the responsive collapse to a dialog.
   * Use one such toolbar per page. Off by default.
   */
  readonly labeledFilterRow = input(false, { transform: booleanAttribute });

  /** Whether the collapsed filter dialog is open. Two-way so a consumer can persist it. */
  readonly filterDialogOpen = model(false);

  /**
   * With {@link labeledFilterRow}, whether the filter row is shown. Two-way so a consumer can
   * persist it.
   */
  readonly filtersExpanded = model(true);

  protected readonly filterRowId = `bit-table-toolbar-filter-row-${nextFilterRowId++}`;

  protected readonly filterAnchorEl = viewChild<ElementRef<HTMLElement>>("filterAnchor");

  private readonly dialogRef = signal<DialogRef<unknown, FilterDialogComponent> | undefined>(
    undefined,
  );

  private readonly filterRows = new Map<string, Signal<ElementRef<HTMLElement> | undefined>>();

  /**
   * The filter button, for anchoring a popover: the collapsed trigger, or in
   * {@link labeledFilterRow} mode the toggle. `undefined` while chips show inline.
   */
  readonly filterButton = viewChild("filterButton", { read: ElementRef<HTMLElement> });

  /**
   * The element for the filter `key`, for anchoring a popover: its trigger button in
   * {@link labeledFilterRow} mode, otherwise its row in the filter dialog. `undefined` while
   * the dialog is closed or drilled in.
   */
  filterRow(key: string): Signal<ElementRef<HTMLElement> | undefined> {
    let row = this.filterRows.get(key);
    if (!row) {
      row = computed(() =>
        this.labeledFilterRow()
          ? this.filters()
              .find((filter) => filter.key() === key)
              ?.triggerElement?.()
          : this.dialogRef()?.componentInstance?.row(key),
      );
      this.filterRows.set(key, row);
    }
    return row;
  }

  /** The filter chips and "Clear all", for anchoring a popover. `undefined` while collapsed. */
  readonly filterChips = computed(() => (this.collapsed() ? undefined : this.filterChipsEl()));

  /** The table this toolbar is projected into; the source of the item count. */
  protected readonly table = inject(BitTableV2Component, { optional: true });

  /** The projected filters, matched by their shared `FILTER_PRESENTER` contract. */
  private readonly filters = contentChildren(FILTER_PRESENTER, { descendants: true });

  /** Whether any filter chips are projected — false for a search-only toolbar. */
  protected readonly hasFilters = computed(() => this.filters().length > 0);

  /**
   * How many selections are applied across the projected filters — the trigger's berry count. In
   * {@link labeledFilterRow} mode a fully selected subtree counts once.
   */
  readonly appliedCount = computed(() => {
    const count = this.labeledFilterRow() ? groupedSelectionCount : selectionCount;
    return this.filters().reduce((total, filter) => total + count(filter), 0);
  });

  /** The filters with a selection — shown as dismissible chips on the collapsed filter row. */
  protected readonly activeFilters = computed(() => this.filters().filter((f) => f.active()));

  /** One chip per active filter, or per selected option of a multi-select, each with its clear call. */
  private readonly activeChips = computed(() =>
    this.activeFilters().flatMap((filter): { chip: ChipGroupItem; clear: () => void }[] => {
      if (this.labeledFilterRow()) {
        return this.labeledChips(filter);
      }
      if (filter.multiple() && filter.selections().length) {
        // Keyed on label so ids survive removals; repeated labels get a suffix.
        const seen = new Map<string, number>();
        return filter.selections().map((selection) => {
          const n = seen.get(selection.label) ?? 0;
          seen.set(selection.label, n + 1);
          return {
            chip: {
              id: `${filter.key()}:${selection.label}${n ? `#${n}` : ""}`,
              label: selection.label,
              accessibleName: `${filter.label()}: ${selection.label}`,
              startIcon: filter.icon(),
            },
            clear: () => filter.deselect(selection.value),
          };
        });
      }
      const summary = filter.summary();
      const label = summary ? `${filter.label()}: ${summary}` : filter.label();
      return [{ chip: { id: filter.key(), label }, clear: () => filter.clear() }];
    }),
  );

  private labeledChips(filter: FilterPresenter): { chip: ChipGroupItem; clear: () => void }[] {
    const groups =
      filter.groupedSelections?.() ??
      filter.selections().map((selection) => ({ ...selection, values: [selection.value] }));
    const seen = new Map<string, number>();
    return groups.map((group) => {
      // The chip shows the value alone; the filter name rides in the tooltip and dismiss name.
      const value = group.qualifier ? `${group.label} (${group.qualifier})` : group.label;
      const full = `${filter.label()}: ${value}`;
      const n = seen.get(group.label) ?? 0;
      seen.set(group.label, n + 1);
      return {
        chip: {
          id: `${filter.key()}:${group.label}${n ? `#${n}` : ""}`,
          label: value,
          accessibleName: full,
          startIcon: filter.icon(),
        },
        clear: () => {
          if (filter.multiple()) {
            group.values.forEach((value) => filter.deselect(value));
          } else {
            filter.clear();
          }
        },
      };
    });
  }

  protected readonly activeChipItems = computed(() => this.activeChips().map((c) => c.chip));

  /** The projected chips, as overflow items — the toolbar feeds these to the list. */
  private readonly projectedItems = contentChildren(OverflowItemDirective, { descendants: true });

  /** Overflow items declared in this template (the "Clear all" button). */
  private readonly localItems = viewChildren(OverflowItemDirective);

  /**
   * Everything competing for the chip row, in DOM order. Passed to `bitOverflowList`
   * via `items`, since it can't query this component's content itself.
   */
  protected readonly overflowItems = computed(() => [
    ...this.projectedItems(),
    ...this.localItems(),
  ]);

  private readonly overflowList = viewChild(OverflowListDirective);
  private readonly filterRowEl = viewChild<ElementRef<HTMLElement>>("filterRow");
  private readonly filterChipsEl = viewChild("filterChips", { read: ElementRef<HTMLElement> });
  private readonly injector = inject(Injector);
  private readonly document = inject(DOCUMENT);
  private readonly activeChipRow = viewChild<ElementRef<HTMLElement>>("activeChipRow");
  private readonly appliedChipsRow = viewChild<ElementRef<HTMLElement>>("appliedChipsRow");

  /** The host, not the filter row: a search-only toolbar hides that row. */
  private readonly toolbarWidth = observedWidth(inject(ElementRef<HTMLElement>));

  /** Unmeasured (0) counts as wide. */
  private readonly wide = computed(() => {
    const width = this.toolbarWidth();
    return width === 0 || width > BREAKPOINTS.sm;
  });

  /**
   * The small-screen layout: a narrow toolbar, or one whose `slot=end` buttons have moved to
   * their own row. Collapses the filters to the trigger and lets the search fill its row.
   */
  private readonly compact = computed(() => !this.wide() || !this.endInline());

  /**
   * Whether the filter row is collapsed to the single trigger + dialog. Always in the compact
   * layout; otherwise, once the row stops fitting on one line. Gated on `ready()` so the
   * first paint doesn't flash the collapsed view.
   */
  protected readonly collapsed = computed(() => {
    if (this.labeledFilterRow()) {
      return false;
    }
    if (this.compact()) {
      return true;
    }
    const list = this.overflowList();
    return (list?.ready() && list.overflow().length > 0) ?? false;
  });

  /** Whether the collapsed trigger renders: the single button that stands in for the chip row. */
  protected readonly showFilterTrigger = computed(() => this.collapsed() && this.hasFilters());

  /** On a wide toolbar the collapse decision isn't known until the chip row has been measured. */
  private readonly collapseSettled = computed(
    () => this.labeledFilterRow() || this.compact() || (this.overflowList()?.ready() ?? false),
  );

  /** Whether the filter row shows a count: always with filters, otherwise only for a range label. */
  protected readonly showCount = computed(
    () =>
      !this.labeledFilterRow() &&
      this.table != null &&
      (this.hasFilters() || this.rangeLabel() != null),
  );

  /** Whether a filter row renders below the search row; gates the divider between the two. */
  protected readonly hasFilterRow = computed(() =>
    this.collapsed() ? this.activeFilters().length > 0 : this.hasFilters() || this.showCount(),
  );

  /** Identical in both states: the design only differs by tooltip and the berry. */
  protected readonly toggleClasses = computed(() => [
    "!tw-size-8",
    "!tw-rounded-lg",
    "!tw-text-base",
    "!tw-bg-bg-secondary",
    "!tw-border-transparent",
    "!tw-text-fg-brand",
    "focus-visible:!tw-ring-2",
    "focus-visible:!tw-ring-border-focus",
  ]);

  protected readonly labeledFilterRowClasses = computed(() => [
    "tw-flex",
    "tw-flex-wrap",
    "tw-gap-2",
    this.insetX(),
    "tw-pb-3",
    ...(this.filtersExpanded() ? [] : ["tw-hidden"]),
  ]);

  protected readonly labeledSearchRowClasses = computed(() => [
    "tw-flex",
    "tw-items-center",
    "tw-gap-2",
    this.isList() ? "tw-py-2" : "tw-py-3",
    this.insetX(),
  ]);

  // No wrap, and the chip group grows to fill the row: its width must not depend on its own
  // content, or hiding a chip would shrink the width the overflow list measures against.
  protected readonly labeledChipsRowClasses = computed(() => [
    "tw-flex",
    "tw-items-center",
    "tw-gap-1.5",
    this.insetX(),
    "tw-pb-2",
  ]);

  /**
   * An enabled `bitCollapseOnScroll` on this element draws the page's seam, so the toolbar leaves
   * the border to it — two `border-color` utilities on one host resolve by stylesheet order. Opted
   * out, the directive draws nothing and the toolbar keeps its own divider.
   */
  private readonly collapse = inject(CollapseOnScrollDirective, { optional: true, self: true });

  protected readonly hostClasses = computed(() => {
    if (this.collapse?.bitCollapseOnScroll()) {
      return "";
    }

    return [
      "tw-border-0",
      "tw-border-b",
      "tw-border-solid",
      "tw-transition-colors",
      "tw-duration-200",
      this.isList() && !this.table?.isScrolled()
        ? "tw-border-transparent"
        : "tw-border-border-base",
    ].join(" ");
  });

  private readonly isList = computed(() => this.table?.presentation() === "list");

  protected readonly insetX = computed(() => (this.isList() ? "tw-px-3" : "tw-px-5"));

  /**
   * The chip row. Collapsed, it stays laid out but invisible so `bitOverflowList` can
   * keep measuring it — `display: none` would zero every width and bounce it back open.
   */
  protected readonly filterRowClasses = computed(() => [
    "tw-flex",
    "tw-flex-wrap",
    "tw-items-center",
    "tw-gap-2",
    this.insetX(),
    ...(this.isList() ? ["tw-pt-0", "tw-pb-2"] : ["tw-py-3.5", "tw-min-h-[60px]"]),
    "empty:tw-hidden",
    ...(this.collapsed()
      ? ["tw-invisible", "tw-pointer-events-none", "tw-absolute", "tw-inset-x-0", "tw-top-0"]
      : []),
  ]);

  protected readonly activeFilterRowClasses = computed(() => [
    this.insetX(),
    ...(this.isList() ? ["tw-pt-0", "tw-pb-2"] : ["tw-py-3"]),
  ]);

  protected readonly searchRowClasses = computed(() => [
    "tw-flex",
    "tw-flex-wrap",
    "tw-items-center",
    "tw-gap-x-3",
    // Row gap for when the `slot=end` controls wrap to their own line on a narrow toolbar.
    "tw-gap-y-4",
    ...(this.isList() ? ["tw-py-3"] : ["tw-py-5"]),
    this.insetX(),
    // Hidden when nothing is projected into it, e.g. a toolbar holding only a range label.
    "[&:not(:has(>:not(:empty)))]:tw-hidden",
    ...(this.hasFilterRow() && !this.isList()
      ? ["tw-border-0", "tw-border-b", "tw-border-solid", "tw-border-border-base"]
      : []),
  ]);

  protected readonly searchClasses = computed(() => [
    "tw-flex",
    "tw-min-w-0",
    "tw-flex-1",
    ...(!this.compact() && !this.labeledFilterRow() ? ["tw-max-w-[25rem]"] : []),
  ]);

  private readonly searchRow = viewChild.required<ElementRef<HTMLElement>>("searchRow");
  private readonly searchRowWidth = observedWidth(() => this.searchRow());
  private readonly endGroup = viewChild(ButtonGroupComponent);

  /** Whether the `slot=end` buttons fit beside the search rather than on their own row. */
  protected readonly endInline = signal(true);

  protected readonly endSlotClasses = computed(() =>
    this.endInline() ? "tw-ms-auto" : "tw-w-full",
  );

  protected readonly endSlotOrientation = computed((): ButtonGroupOrientation =>
    this.endInline() ? "horizontal" : "auto",
  );

  constructor() {
    // Compares against the buttons' natural width rather than where they currently wrap, so
    // moving them to their own row can't change the outcome.
    afterRenderEffect(() => {
      if (this.labeledFilterRow()) {
        this.endInline.set(true);
        return;
      }
      const rowWidth = this.searchRowWidth();
      const needed = this.endGroup()?.naturalWidth() ?? 0;
      const trigger = this.showFilterTrigger() ? this.filterButton()?.nativeElement : undefined;
      if (!this.wide()) {
        this.endInline.set(false);
        return;
      }
      if (rowWidth === 0 || needed === 0) {
        this.endInline.set(true);
        return;
      }
      const gap = parseFloat(getComputedStyle(this.searchRow().nativeElement).columnGap) || 0;
      const rem = parseFloat(getComputedStyle(this.document.documentElement).fontSize) || 16;
      const triggerWidth = trigger ? measureWidth(trigger) + gap : 0;
      this.endInline.set(SEARCH_MIN_REM * rem + triggerWidth + gap + needed <= rowWidth);
    });

    // Chips and the item count change width in place — a chip's label grows to
    // "Type: Login", the count gains a digit (and its width is what the row reserves
    // for the trigger). `bitOverflowList` only remeasures when the item set changes,
    // so its cached widths would go stale and the collapse decision with them.
    effect(() => {
      for (const filter of this.filters()) {
        filter.active();
        filter.summary();
        filter.groupedSelections?.();
      }
      this.countLength();
      this.overflowList()?.remeasure();
    });

    // Reconcile the model against the dialog. The trigger gates opening only: a dialog already up
    // stays up when the chip row goes inline, so a resize can't drop a drill-in page or its focus.
    effect(() => {
      const open = this.filterDialogOpen();
      const canOpen = this.showFilterTrigger();
      const settled = this.collapseSettled();
      untracked(() => {
        const ref = this.dialogRef();
        if (open && !ref) {
          if (canOpen) {
            this.showFilterDialog();
          } else if (settled) {
            // No trigger could have opened it, so drop the state rather than let it open later.
            this.filterDialogOpen.set(false);
          }
        } else if (!open && ref) {
          void ref.close();
        }
      });
    });
  }

  protected clearChip(chip: ChipGroupItem): void {
    const focused = this.document.activeElement;
    const currentRow = () =>
      this.labeledFilterRow() ? this.appliedChipsRow() : this.activeChipRow();
    const inRow = focused instanceof HTMLElement && currentRow()?.nativeElement.contains(focused);
    this.activeChips()
      .find((c) => c.chip.id === chip.id)
      ?.clear();
    // Removing the last chip drops its element (or the row); popover dismissals restore their own focus.
    if (inRow) {
      focusAfterRender(this.injector, () => {
        if (focused?.isConnected) {
          return null;
        }
        const buttons = currentRow()?.nativeElement.querySelectorAll<HTMLElement>(
          "bit-chip:not([hidden]) [bit-chip-dismiss-button]",
        );
        return buttons?.[buttons.length - 1] ?? this.filterButton()?.nativeElement;
      });
    }
  }

  /** Rows matching the active filters — shown as the "N items" count on the filter row. */
  protected readonly itemCount = computed(() => this.table?.filteredCount() ?? 0);

  /** The {@link rangeLabel} text for the rows on screen, or `undefined` when none is set. */
  protected readonly rangeText = computed(() => {
    const range = this.table?.rowRange();
    return range && this.rangeLabel()?.(range);
  });

  /**
   * {@link rangeText} split around its "start–end" run (e.g. "1–10"), which renders emphasized.
   * The run is found by its numbers so the consumer's wording and separator can vary by locale; a
   * label without one (e.g. "0 members") renders whole in `before`.
   */
  protected readonly rangeParts = computed(() => {
    const text = this.rangeText();
    const range = this.table?.rowRange();
    if (text == null || range == null) {
      return undefined;
    }
    const match =
      range.total > 0
        ? new RegExp(`(?<!\\d)${range.start}\\D{1,3}${range.end}(?!\\d)`).exec(text)
        : null;
    if (match == null) {
      return { before: text, range: "", after: "" };
    }
    return {
      before: text.slice(0, match.index),
      range: match[0],
      after: text.slice(match.index + match[0].length),
    };
  });

  /** The count's width tracks its length, not its value — see the remeasure effect. */
  private readonly countLength = computed(
    () => (this.rangeText() ?? String(this.itemCount())).length,
  );

  /** The collapsed trigger's click. */
  protected openFilterDialog(): void {
    this.filterDialogOpen.set(true);
  }

  protected toggleFilterRow(): void {
    this.filtersExpanded.set(!this.filtersExpanded());
  }

  private showFilterDialog(): void {
    const ref = this.dialogService.open<unknown, FilterDialogParams, FilterDialogComponent>(
      FilterDialogComponent,
      { data: { filters: this.filters } },
    );
    this.dialogRef.set(ref);

    // `takeUntilDestroyed` matters for the persisting consumer: views are destroyed before root
    // providers, so `CdkDialog`'s own teardown can't write a spurious `false` back out.
    ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.dialogRef.set(undefined);
      this.filterDialogOpen.set(false);
    });
  }

  /** Whether to offer column customization. */
  protected readonly canCustomizeColumns = computed(
    () => this.table?.canCustomizeColumns() ?? false,
  );

  protected openCustomizeColumns(): void {
    this.table?.openCustomizeColumns();
  }

  /** Reset every projected filter's selection. Excludes search. */
  protected clearAll(): void {
    this.filters().forEach((filter) => filter.clear());
    // Clearing removes this button, so hand focus to the first chip in its row, or in labeled
    // mode, where the chips go too, to the toggle.
    focusAfterRender(this.injector, () =>
      this.labeledFilterRow()
        ? this.filterButton()?.nativeElement
        : this.filterRowEl()?.nativeElement.querySelector<HTMLElement>("button[bit-chip-content]"),
    );
  }
}
