import { DomPortal, DomPortalOutlet } from "@angular/cdk/portal";
import { DOCUMENT, NgTemplateOutlet } from "@angular/common";
import {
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
import { CheckboxModule } from "../../checkbox";
import { ChipGroupComponent, ChipGroupItem } from "../../chips";
import { DialogRef, DialogService } from "../../dialog";
import {
  FilterDialogComponent,
  FilterDialogParams,
} from "../../filter-menu/filter-dialog.component";
import { FILTER_PRESENTER, FilterPresenter, selectionCount } from "../../filter-menu/filter-tokens";
import { IconComponent } from "../../icon";
import { IconButtonModule } from "../../icon-button";
import { CollapseOnScrollDirective } from "../../layout/collapse-on-scroll.directive";
import { MenuModule, MenuTriggerForDirective } from "../../menu";
import {
  OverflowItemDirective,
  OverflowListDirective,
  OverflowTriggerDirective,
  measureWidth,
  observedWidth,
} from "../../overflow-list";
import { TooltipDirective } from "../../tooltip";
import { focusAfterRender } from "../../utils/focus-after-render";
import { BREAKPOINTS } from "../../utils/responsive-utils";

import { TableRowRange } from "./bit-table-paginator.component";
import { BitTableV2Component } from "./table-v2.component";

/** The narrowest the search gets before the `slot=end` buttons move to their own row. */
const SEARCH_MIN_REM = 15;

/** The chip row's gap, in px. Matches `tw-gap-2`. */
const FILTER_ROW_GAP = 8;

/**
 * What the toolbar does with filter chips that don't fit on the chip row:
 * - `"dialog"` — collapse the whole row to one trigger that opens the filter dialog. Always on a
 *   compact toolbar.
 * - `"menu"` — keep the chips that fit inline and list the rest in a "More" menu at the end of the
 *   row, each opening its options inside that menu.
 */
export type TableFilterOverflow = "dialog" | "menu";

/**
 * Toolbar for `bit-table-v2`. Project a `<bit-search>` (its own slot), filter chips,
 * and arbitrary controls via `slot="end"`. Chips register with the table directly;
 * the toolbar doesn't own filter state.
 */
@Component({
  selector: "bit-table-toolbar",
  templateUrl: "./bit-table-toolbar.component.html",
  imports: [
    NgTemplateOutlet,
    I18nPipe,
    IconButtonModule,
    IconComponent,
    BerryComponent,
    ChipGroupComponent,
    ButtonModule,
    ButtonGroupComponent,
    CheckboxModule,
    MenuModule,
    OverflowListDirective,
    OverflowItemDirective,
    OverflowTriggerDirective,
    TooltipDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: "tw-block",
    "[class]": "hostClasses()",
  },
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

  /** How the chip row handles chips that don't fit. See {@link TableFilterOverflow}. */
  readonly filterOverflow = input<TableFilterOverflow>("dialog");

  /** Whether the collapsed filter dialog is open. Two-way so a consumer can persist it. */
  readonly filterDialogOpen = model(false);

  /**
   * Whether the "More" menu of overflowed filters is open. `filterOverflow="menu"` only. Two-way
   * so a consumer can open it, e.g. to anchor a popover to one of its rows via {@link filterRow}.
   */
  readonly filterMenuOpen = model(false);

  /**
   * Keys of the filters pinned to the chip row. `filterOverflow="menu"` only. Pinned chips lead
   * the top row and always show: those it can't fit wrap onto rows beneath it. The unpinned chips
   * fill what's left of the top row, and the rest go behind the "More" button, which stays while
   * anything is pinned so the menu's "Pin filters" page can unpin it. Two-way; a consumer persists
   * it.
   */
  readonly pinnedFilters = model<readonly string[]>([]);

  protected readonly menuMode = computed(() => this.filterOverflow() === "menu");

  private readonly dialogRef = signal<DialogRef<unknown, FilterDialogComponent> | undefined>(
    undefined,
  );

  private readonly filterRows = new Map<string, Signal<ElementRef<HTMLElement> | undefined>>();

  /** The collapsed filter button, for anchoring a popover. `undefined` while chips show inline. */
  readonly filterButton = viewChild("filterButton", { read: ElementRef<HTMLElement> });

  /**
   * The list-page row for `key` in whichever surface holds the overflowed filters: the filter
   * dialog, or the "More" menu. `undefined` while that surface is closed or drilled in.
   */
  filterRow(key: string): Signal<ElementRef<HTMLElement> | undefined> {
    let row = this.filterRows.get(key);
    if (!row) {
      row = computed(() => this.dialogRef()?.componentInstance?.row(key) ?? this.menuRow(key));
      this.filterRows.set(key, row);
    }
    return row;
  }

  private readonly filterChipRefs = new Map<string, Signal<ElementRef<HTMLElement> | undefined>>();

  /**
   * The chip for `key` while it's on screen, inline or in a pinned row beneath, for anchoring a
   * popover. `undefined` while it's behind the "More" button.
   */
  filterChip(key: string): Signal<ElementRef<HTMLElement> | undefined> {
    let chip = this.filterChipRefs.get(key);
    if (!chip) {
      chip = computed(() => {
        if (this.collapsed()) {
          return undefined;
        }
        const filter = this.filters().find((f) => this.keyOf(f) === key);
        const item = filter?.overflowItem;
        if (!item) {
          return undefined;
        }
        return this.overflowedFilters().includes(filter) ? undefined : item.elementRef;
      });
      this.filterChipRefs.set(key, chip);
    }
    return chip;
  }

  /** The filter chips and "Clear all", for anchoring a popover. `undefined` while collapsed. */
  readonly filterChips = computed(() => (this.collapsed() ? undefined : this.filterChipsEl()));

  /** The table this toolbar is projected into; the source of the item count. */
  protected readonly table = inject(BitTableV2Component, { optional: true });

  /** The projected filters, matched by their shared `FILTER_PRESENTER` contract. */
  private readonly filters = contentChildren(FILTER_PRESENTER, { descendants: true });

  /** Whether any filter chips are projected — false for a search-only toolbar. */
  protected readonly hasFilters = computed(() => this.filters().length > 0);

  /** How many options are selected across the projected filters — the trigger's berry count. */
  readonly appliedCount = computed(() =>
    this.filters().reduce((total, filter) => total + selectionCount(filter), 0),
  );

  /** The filters with a selection — shown as dismissible chips on the collapsed filter row. */
  protected readonly activeFilters = computed(() => this.filters().filter((f) => f.active()));

  /** One chip per active filter, or per selected option of a multi-select, each with its clear call. */
  private readonly activeChips = computed(() =>
    this.activeFilters().flatMap((filter): { chip: ChipGroupItem; clear: () => void }[] => {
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

  protected readonly activeChipItems = computed(() => this.activeChips().map((c) => c.chip));

  /** The projected chips, as overflow items — the toolbar feeds these to the list. */
  private readonly projectedItems = contentChildren(OverflowItemDirective, { descendants: true });

  /** Overflow items declared in this template (the "Clear all" button). */
  private readonly localItems = viewChildren(OverflowItemDirective);

  /**
   * Everything competing for the chip row, in DOM order. Passed to `bitOverflowList`
   * via `items`, since it can't query this component's content itself.
   */
  protected readonly overflowItems = computed(() => {
    const pinned = this.pinnedItems();
    return [
      // Pinned first, so the list fits them before anything else; they're drawn first too.
      ...pinned,
      ...this.projectedItems().filter((item) => !pinned.includes(item)),
      ...this.localItems(),
    ];
  });

  /** The pinned chips' overflow items, in row order. Empty outside `menu` mode. */
  private readonly pinnedItems = computed(() =>
    this.menuMode()
      ? this.filters().flatMap((filter) =>
          this.pinned(filter) && filter.overflowItem ? [filter.overflowItem] : [],
        )
      : [],
  );

  /** The chips the top row's overflow list has hidden, in row order. */
  private readonly hiddenFilters = computed((): readonly FilterPresenter[] => {
    const list = this.overflowList();
    if (!this.menuMode() || !list) {
      return [];
    }
    const items = list.items();
    const hidden = new Set(list.overflow().map((index) => items[index]));
    return this.filters().filter(
      (filter) => filter.overflowItem != null && hidden.has(filter.overflowItem),
    );
  });

  /** The pinned chips the top row couldn't fit: drawn in the rows beneath it. */
  private readonly pinnedBeneath = computed(() =>
    this.hiddenFilters().flatMap((filter) =>
      this.pinned(filter) && filter.overflowItem ? [filter.overflowItem] : [],
    ),
  );

  protected readonly anyPinnedBeneath = computed(() => this.pinnedBeneath().length > 0);

  /** Whether the "More" button shows: something is behind it, or its menu has a row to offer. */
  protected readonly showMore = computed(
    () =>
      this.overflowedFilters().length > 0 ||
      this.appliedCount() > 0 ||
      this.pinnedFilters().length > 0,
  );

  private readonly pinnedTopEl = viewChild("pinnedTop", { read: ElementRef<HTMLElement> });
  private readonly pinnedBeneathEl = viewChild("pinnedBeneath", { read: ElementRef<HTMLElement> });

  /** Where each pinned chip has been moved to. A detach puts it back in its projected slot. */
  private readonly placed = new Map<OverflowItemDirective, DomPortalOutlet>();

  /**
   * Moves the pinned chips out of their projected slots: to the front of the top row, or to the
   * rows beneath once the top row has overflowed them. Rebuilt in row order on every change, so
   * the front of the row reads in the chips' order. After render, so the list has applied its
   * pass; the rows beneath undo its hide by class.
   */
  private readonly placePinned = afterRenderEffect(() => {
    const top = this.pinnedTopEl()?.nativeElement;
    const beneath = this.pinnedBeneathEl()?.nativeElement;
    const pinned = this.pinnedItems();
    const overflowed = this.pinnedBeneath();
    for (const outlet of this.placed.values()) {
      outlet.detach();
    }
    this.placed.clear();
    if (!top || !beneath) {
      return;
    }
    for (const item of pinned) {
      const outlet = new DomPortalOutlet(overflowed.includes(item) ? beneath : top);
      outlet.attach(new DomPortal(item.elementRef));
      this.placed.set(item, outlet);
    }
  });

  private readonly overflowList = viewChild(OverflowListDirective);
  private readonly filterRowEl = viewChild<ElementRef<HTMLElement>>("filterRow");
  private readonly filterChipsEl = viewChild("filterChips", { read: ElementRef<HTMLElement> });
  private readonly injector = inject(Injector);
  private readonly document = inject(DOCUMENT);
  private readonly activeChipRow = viewChild<ElementRef<HTMLElement>>("activeChipRow");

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
  protected readonly compact = computed(() => !this.wide() || !this.endInline());

  /**
   * Whether the filter row is collapsed to the single trigger + dialog. Never in `menu` mode.
   * Otherwise always in the compact layout, and once the row stops fitting on one line. Gated on
   * `ready()` so the first paint doesn't flash the collapsed view.
   */
  protected readonly collapsed = computed(() => {
    if (this.menuMode()) {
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
    () => this.compact() || (this.overflowList()?.ready() ?? false),
  );

  /** Whether the filter row shows a count: always with filters, otherwise only for a range label. */
  protected readonly showCount = computed(
    () => this.table != null && (this.hasFilters() || this.rangeLabel() != null),
  );

  /** Whether a filter row renders below the search row; gates the divider between the two. */
  protected readonly hasFilterRow = computed(() =>
    this.collapsed() ? this.activeFilters().length > 0 : this.hasFilters() || this.showCount(),
  );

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
    // In `menu` mode the overflow list keeps the row to one line, so a chip the first paint has
    // yet to hide stays out of sight until the row has been measured.
    ...(this.menuMode()
      ? ["tw-flex-nowrap", ...(this.overflowList()?.ready() ? [] : ["tw-invisible"])]
      : ["tw-flex-wrap"]),
    "tw-items-center",
    "tw-gap-2",
    this.insetX(),
    ...(this.isList() ? ["tw-pt-0", "tw-pb-2"] : ["tw-py-3.5", "tw-min-h-[60px]"]),
    "empty:tw-hidden",
    ...(this.collapsed()
      ? ["tw-invisible", "tw-pointer-events-none", "tw-absolute", "tw-inset-x-0", "tw-top-0"]
      : []),
  ]);

  private readonly countEl = viewChild("count", { read: ElementRef<HTMLElement> });
  private readonly filterRowWidth = observedWidth(() => this.filterRowEl());
  private readonly countWidth = observedWidth(() => this.countEl());

  /**
   * The chip row's budget in `menu` mode: the row less the item count, which sits outside the
   * overflow list there (the "More" button is its trigger) and measures 0 while hidden. `null`
   * otherwise, so the list measures its own host.
   */
  protected readonly overflowContainerWidth = computed(() => {
    if (!this.menuMode() || this.filterRowWidth() === 0) {
      return null;
    }
    const count = this.countWidth();
    return this.filterRowWidth() - (count > 0 ? count + FILTER_ROW_GAP : 0);
  });

  protected readonly countClasses =
    "tw-ms-auto tw-flex-none tw-whitespace-nowrap tw-text-sm tw-tabular-nums tw-text-fg-body-subtle";

  // The chip popover's sizing, so a filter reads the same from the "More" menu as from its chip.
  protected readonly menuBodyClasses =
    "tw-flex tw-max-h-96 tw-min-w-72 tw-max-w-[min(32rem,calc(100vw-3.25rem))] tw-flex-col [&_[data-filter-scroll]]:-tw-mx-2 [&_[data-filter-scroll]]:-tw-mb-2 [&_[data-filter-scroll]]:tw-px-2 [&_[data-filter-scroll]]:tw-pb-2";

  protected readonly menuRowClasses =
    "tw-flex tw-w-full tw-items-center tw-gap-2 tw-rounded tw-border-none tw-bg-transparent tw-px-3 tw-py-2 tw-text-start tw-text-sm tw-text-fg-body hover:tw-bg-bg-brand-softer focus-visible:tw-z-10 focus-visible:tw-outline-none focus-visible:tw-ring-2 focus-visible:tw-ring-inset focus-visible:tw-ring-border-focus";

  /** The filters behind the "More" button, in row order: hidden by the top row and not pinned. */
  protected readonly overflowedFilters = computed(() =>
    this.hiddenFilters().filter((filter) => !this.pinned(filter)),
  );

  /** Selections behind the "More" button — its berry count. */
  protected readonly overflowedCount = computed(() =>
    this.overflowedFilters().reduce((total, filter) => total + selectionCount(filter), 0),
  );

  /** The "More" menu's page: its list, the "Pin filters" page, or a filter drilled into. */
  private readonly menuPage = signal<"list" | "pins" | FilterPresenter>("list");

  /** The overflowed filter drilled into inside the "More" menu; `undefined` on any other page. */
  protected readonly menuFilter = computed(() => {
    const page = this.menuPage();
    return typeof page === "object" ? page : undefined;
  });

  protected readonly menuFilterCount = computed(() => {
    const filter = this.menuFilter();
    return filter ? selectionCount(filter) : 0;
  });

  protected readonly moreTrigger = viewChild<MenuTriggerForDirective>("moreTrigger");
  private readonly menuRowEls = viewChildren("menuRow", { read: ElementRef<HTMLElement> });
  private readonly menuBackEl = viewChild("menuBack", { read: ElementRef<HTMLElement> });

  /**
   * A filter's key, or `undefined` for the tick between a chip registering and Angular binding
   * its required `key` input. Reading it still subscribes, so a signal reader re-runs once bound.
   */
  private keyOf(filter: FilterPresenter): string | undefined {
    try {
      return filter.key();
    } catch {
      return undefined;
    }
  }

  /** The "More" menu's list-page row for filter `key`. */
  private menuRow(key: string): ElementRef<HTMLElement> | undefined {
    const index = this.overflowedFilters().findIndex((filter) => this.keyOf(filter) === key);
    return index === -1 ? undefined : this.menuRowEls()[index];
  }

  /** Kept out of the template so no whitespace lands between the label and the colon. */
  protected menuRowLabel(filter: FilterPresenter): string {
    return filter.summary() ? `${filter.label()}: ${filter.summary()}` : filter.label();
  }

  protected readonly pinsPage = computed(() => this.menuPage() === "pins");

  /** The filters a user can pin: those on the chip row, in row order. */
  protected readonly pinnableFilters = computed(() =>
    this.filters().filter((filter) => filter.overflowItem != null),
  );

  protected pinned(filter: FilterPresenter): boolean {
    return this.pinnedFilters().includes(this.keyOf(filter) ?? "");
  }

  protected togglePin(filter: FilterPresenter): void {
    const key = filter.key();
    const pins = this.pinnedFilters();
    this.pinnedFilters.set(pins.includes(key) ? pins.filter((k) => k !== key) : [...pins, key]);
  }

  protected openPinsPage(): void {
    this.menuPage.set("pins");
    focusAfterRender(this.injector, () => this.menuBackEl()?.nativeElement);
  }

  /** A row tap: drill into a filter that has options, or flip a toggle in place. */
  protected selectMenuFilter(filter: FilterPresenter): void {
    if (filter.optionsTemplate()) {
      this.menuPage.set(filter);
      focusAfterRender(this.injector, () => this.menuBackEl()?.nativeElement);
    } else {
      filter.flip();
    }
  }

  /** Return from a drill-in to the "More" menu's list, with focus on the row just left. */
  protected backToMenuList(): void {
    const key = this.menuFilter()?.key();
    this.menuPage.set("list");
    focusAfterRender(this.injector, () =>
      key ? this.menuRow(key)?.nativeElement : this.menuPinsRowEl()?.nativeElement,
    );
  }

  private readonly menuPinsRowEl = viewChild("menuPinsRow", { read: ElementRef<HTMLElement> });

  /** Reset the drilled-into filter's selection; focus stays on the surviving back button. */
  protected clearMenuFilter(): void {
    this.menuFilter()?.clear();
    focusAfterRender(this.injector, () => this.menuBackEl()?.nativeElement);
  }

  /** Reset every projected filter from the "More" menu, which closes since its row goes with it. */
  protected clearAllFromMenu(): void {
    this.filters().forEach((filter) => filter.clear());
    this.filterMenuOpen.set(false);
  }

  protected onMoreMenuClosed(): void {
    this.menuPage.set("list");
  }

  /** The last open state seen on the trigger, so only a transition writes {@link filterMenuOpen}. */
  private readonly menuWasOpen = signal(false);

  // The overflow list hides a chip it overflowed by attribute and inline style; the chip is still
  // one of its items. `!important` is what beats the inline style, with the chip's own display.
  protected readonly pinnedBeneathClasses = computed(() => [
    "tw-flex",
    "tw-flex-wrap",
    "tw-items-center",
    "tw-gap-2",
    "[&>bit-filter-menu]:!tw-inline-flex",
    "[&>bit-filter-toggle]:!tw-inline-flex",
    this.insetX(),
    this.anyPinnedBeneath() ? (this.isList() ? "tw-pb-2" : "tw-pb-3.5") : "tw-hidden",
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
    ...(this.compact() ? [] : ["tw-max-w-[25rem]"]),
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

    // The "More" menu follows its model, and the model follows the menu. Opening needs a
    // measured row with something overflowed to anchor to; asked for without one, the model is
    // dropped rather than left to open later.
    effect(() => {
      const open = this.filterMenuOpen();
      const trigger = this.moreTrigger();
      const canOpen = this.showMore();
      const settled = this.overflowList()?.ready() ?? false;
      untracked(() => {
        if (!trigger || open === trigger.isOpen()) {
          return;
        }
        if (!open || canOpen) {
          trigger.toggleMenu();
        } else if (settled) {
          this.filterMenuOpen.set(false);
        }
      });
    });
    effect(() => {
      const isOpen = this.moreTrigger()?.isOpen() ?? false;
      untracked(() => {
        if (isOpen !== this.menuWasOpen()) {
          this.menuWasOpen.set(isOpen);
          this.filterMenuOpen.set(isOpen);
        }
      });
    });
  }

  protected clearChip(chip: ChipGroupItem): void {
    const focused = this.document.activeElement;
    const inRow =
      focused instanceof HTMLElement && this.activeChipRow()?.nativeElement.contains(focused);
    this.activeChips()
      .find((c) => c.chip.id === chip.id)
      ?.clear();
    // Removing the last chip drops its element (or the row); popover dismissals restore their own focus.
    if (inRow) {
      focusAfterRender(this.injector, () => {
        if (focused?.isConnected) {
          return null;
        }
        const buttons = this.activeChipRow()?.nativeElement.querySelectorAll<HTMLElement>(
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
    // Clearing removes this button, so hand focus to the first chip in its row.
    focusAfterRender(this.injector, () =>
      this.filterRowEl()?.nativeElement.querySelector<HTMLElement>("button[bit-chip-content]"),
    );
  }
}
