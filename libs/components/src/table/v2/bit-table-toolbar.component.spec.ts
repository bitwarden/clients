import { ChangeDetectionStrategy, Component, ElementRef, signal, viewChild } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { MockProxy, mock } from "jest-mock-extended";
import { Observable, Subject } from "rxjs";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { StateProvider } from "@bitwarden/state";

import { ChipComponent, ChipGroupComponent } from "../../chips";
import { DialogRef, DialogService } from "../../dialog";
import {
  FilterDialogComponent,
  FilterDialogParams,
} from "../../filter-menu/filter-dialog.component";
import { FilterMenuComponent } from "../../filter-menu/filter-menu.component";
import { FilterOptionComponent } from "../../filter-menu/filter-option.component";
import { FilterToggleComponent } from "../../filter-menu/filter-toggle.component";
import { CollapseOnScrollDirective } from "../../layout/collapse-on-scroll.directive";
import { SearchComponent } from "../../search/search.component";
import { TooltipDirective } from "../../tooltip";
import { StorybookStateProvider } from "../../utils";
import { I18nMockService } from "../../utils/i18n-mock.service";

import { BitCellDefDirective } from "./bit-cell-def.directive";
import { BitCellComponent } from "./bit-cell.component";
import { BitColumnComponent } from "./bit-column.component";
import { BitHeaderCellComponent } from "./bit-header-cell.component";
import { BitTablePaginatorComponent, TableRowRange } from "./bit-table-paginator.component";
import { BitTableToolbarComponent } from "./bit-table-toolbar.component";
import {
  CustomizeColumnsDialogComponent,
  CustomizeColumnsDialogParams,
} from "./customize-columns-dialog.component";
import { defineTable } from "./table-def";
import { TableStateKey } from "./table-state-keys";
import { BitTableV2Component } from "./table-v2.component";

/** A narrow and a wide toolbar width, either side of the toolbar's `sm` (640px) threshold. */
const NARROW = 400;
const WIDE = 1000;

/**
 * JSDOM has no layout, so nothing ever measures a width. Stands in for `ResizeObserver`, reporting
 * `rowWidth` for every observed element as soon as it's observed and again on `setRowWidth`.
 */
let rowWidth = NARROW;
const observers = new Set<ResizeObserverStub>();

class ResizeObserverStub {
  private readonly targets: Element[] = [];

  constructor(private readonly callback: ResizeObserverCallback) {
    observers.add(this);
  }

  observe(target: Element) {
    this.targets.push(target);
    this.report(target);
  }

  unobserve() {}

  disconnect() {
    observers.delete(this);
  }

  // `:empty` elements are `empty:tw-hidden`, so they measure 0.
  report(target: Element) {
    const width = target.matches(":empty") ? 0 : rowWidth;
    const entry = { target, contentRect: { width } } as unknown as ResizeObserverEntry;
    this.callback([entry], this as unknown as ResizeObserver);
  }

  reportAll() {
    this.targets.forEach((target) => this.report(target));
  }
}

/** Resizes every observed element, as a drawer or window resize would. */
const setRowWidth = (width: number) => {
  rowWidth = width;
  observers.forEach((observer) => observer.reportAll());
};

const originalResizeObserver = globalThis.ResizeObserver;

beforeEach(() => {
  rowWidth = NARROW;
  observers.clear();
  globalThis.ResizeObserver = ResizeObserverStub as unknown as typeof ResizeObserver;
});

afterEach(() => {
  globalThis.ResizeObserver = originalResizeObserver;
});

@Component({
  imports: [BitTableToolbarComponent, FilterToggleComponent, SearchComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <bit-table-toolbar>
      <bit-search placeholder="Search"></bit-search>
      <bit-filter-toggle
        key="favorites"
        label="Favorites"
        icon="bwi-star"
        iconActive="bwi-star-f"
      ></bit-filter-toggle>
    </bit-table-toolbar>
  `,
})
class HostComponent {
  readonly search = viewChild.required(SearchComponent);
  readonly toggle = viewChild.required(FilterToggleComponent);
}

/** A search-only toolbar: no filter chips projected, so no filter row should lay out. */
@Component({
  imports: [BitTableToolbarComponent, SearchComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <bit-table-toolbar>
      <bit-search placeholder="Search"></bit-search>
    </bit-table-toolbar>
  `,
})
class SearchOnlyHostComponent {}

/** A toolbar carrying `bitCollapseOnScroll`, whose enabled state decides who draws the divider. */
@Component({
  imports: [BitTableToolbarComponent, CollapseOnScrollDirective, SearchComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <bit-table-toolbar [bitCollapseOnScroll]="collapse()">
      <bit-search placeholder="Search"></bit-search>
    </bit-table-toolbar>
  `,
})
class CollapsingHostComponent {
  readonly collapse = signal(true);
}

describe("BitTableToolbarComponent", () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;

  const clearAllButton = () =>
    fixture.nativeElement.querySelector(
      "#bit-table-toolbar_button_clear-all",
    ) as HTMLButtonElement | null;

  // The button stays in the DOM so the overflow list's item set never changes; `tw-hidden`
  // is what hides it. Assert on visibility rather than presence.
  const clearAllVisible = () => {
    const button = clearAllButton();
    return button != null && !button.classList.contains("tw-hidden");
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent, SearchOnlyHostComponent, CollapsingHostComponent],
      providers: [
        {
          provide: I18nService,
          useFactory: () =>
            new I18nMockService({
              filters: "Filters",
              clearAll: "Clear all",
              showMore: "Show more",
              showMoreCount: (count?: string) => `Show ${count} more`,
              search: "Search",
              resetSearch: "Reset search",
              clearSearchTooltip: "Clear by clicking here or pressing Esc.",
              removeItem: (name?: string) => `Remove ${name}`,
            }),
        },
        { provide: DialogService, useValue: mock<DialogService>() },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    fixture.detectChanges();
  });

  it("hides the clear-all button when no filter is active", () => {
    expect(clearAllVisible()).toBe(false);
  });

  it("shows the clear-all button once a filter becomes active", () => {
    host.toggle().flip();
    fixture.detectChanges();

    expect(clearAllVisible()).toBe(true);
  });

  it("clears active filter chips but leaves the search term untouched", () => {
    host.toggle().flip();
    host.search().onChange("vault");
    fixture.detectChanges();

    expect(host.toggle().active()).toBe(true);
    expect(host.search().value()).toBe("vault");

    clearAllButton()!.click();
    fixture.detectChanges();

    expect(host.toggle().active()).toBe(false);
    expect(host.search().value()).toBe("vault");
    expect(clearAllVisible()).toBe(false);
  });
  it("tooltips an active filter chip with its full applied label", () => {
    host.toggle().flip();
    fixture.detectChanges();

    const chip = fixture.debugElement.query(By.css("bit-chip"));
    expect(chip).not.toBeNull();
    expect(chip.injector.get(TooltipDirective).tooltipContent()).toBe("Favorites");
  });

  it("leaves the filter row free of element children when no filters are projected", () => {
    const searchOnly = TestBed.createComponent(SearchOnlyHostComponent);
    searchOnly.detectChanges();

    // `empty:tw-hidden` collapses the row, and `:empty` ignores comments but not elements
    // -- so an unconditional child here would leave an empty strip under the search row.
    const filterRow = searchOnly.nativeElement.querySelector("[bitOverflowList]") as HTMLElement;
    expect(filterRow).not.toBeNull();
    expect(filterRow.childElementCount).toBe(0);
  });

  it("wraps a search-only toolbar's end-slot controls to their own line when narrow", async () => {
    const searchOnly = TestBed.createComponent(SearchOnlyHostComponent);
    searchOnly.autoDetectChanges();
    await searchOnly.whenStable();

    const endSlot = searchOnly.nativeElement.querySelector(".empty\\:tw-hidden") as HTMLElement;
    expect(endSlot.classList).toContain("tw-w-full");
    expect(endSlot.classList).not.toContain("tw-ms-auto");
  });

  describe("with bitCollapseOnScroll", () => {
    let collapsing: ComponentFixture<CollapsingHostComponent>;

    const toolbar = () =>
      collapsing.nativeElement.querySelector("bit-table-toolbar") as HTMLElement;

    beforeEach(() => {
      collapsing = TestBed.createComponent(CollapsingHostComponent);
      collapsing.detectChanges();
    });

    it("leaves the divider to the directive while it is enabled", () => {
      // The directive draws the page's seam on this same host, and two `border-color` utilities
      // there would resolve by stylesheet order rather than by either one's intent.
      expect(toolbar().className).not.toContain("tw-border-border-base");
    });

    it("keeps its own divider when the directive is opted out", () => {
      collapsing.componentInstance.collapse.set(false);
      collapsing.detectChanges();

      expect(toolbar().className).toContain("tw-border-b");
    });
  });

  describe("filterDialogOpen", () => {
    let dialogService: MockProxy<DialogService>;
    let closed: Subject<unknown>;
    let ref: {
      closed: Subject<unknown>;
      close: jest.Mock;
      componentInstance: { row: jest.Mock };
    };
    const row = new ElementRef(document.createElement("button"));

    const toolbar = () =>
      fixture.debugElement.query(By.directive(BitTableToolbarComponent))
        .componentInstance as BitTableToolbarComponent;

    const setOpen = (open: boolean) => {
      toolbar().filterDialogOpen.set(open);
      fixture.detectChanges();
    };

    beforeEach(() => {
      dialogService = TestBed.inject(DialogService) as MockProxy<DialogService>;
      closed = new Subject();
      ref = {
        closed,
        close: jest.fn(() => closed.next(undefined)),
        componentInstance: { row: jest.fn((key: string) => (key === "vault" ? row : undefined)) },
      };
      dialogService.open.mockReturnValue(ref as unknown as DialogRef);
    });

    it("opens the filter dialog once when set to true", () => {
      setOpen(true);
      setOpen(true);

      expect(dialogService.open).toHaveBeenCalledTimes(1);
    });

    it("closes the dialog when set back to false", () => {
      setOpen(true);
      setOpen(false);

      expect(ref.close).toHaveBeenCalled();
    });

    it("writes false back when the user dismisses the dialog", () => {
      setOpen(true);
      closed.next(undefined);

      expect(toolbar().filterDialogOpen()).toBe(false);
    });

    it("exposes a dialog row while the dialog is open", () => {
      const vaultRow = toolbar().filterRow("vault");
      expect(vaultRow()).toBeUndefined();

      setOpen(true);
      expect(vaultRow()).toBe(row);

      closed.next(undefined);
      expect(vaultRow()).toBeUndefined();
    });

    it("returns a stable signal per key", () => {
      expect(toolbar().filterRow("vault")).toBe(toolbar().filterRow("vault"));
    });

    it("can reopen after the dialog closes", () => {
      setOpen(true);
      closed.next(undefined);
      fixture.detectChanges();
      setOpen(true);

      expect(dialogService.open).toHaveBeenCalledTimes(2);
    });
  });
});

/**
 * A collapsed toolbar's filter row with both kinds of chip: a multi-select that draws one
 * chip per selected option, and a single-select that draws one chip.
 */
@Component({
  imports: [BitTableToolbarComponent, FilterMenuComponent, FilterOptionComponent, SearchComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <bit-table-toolbar>
      <bit-search placeholder="Search"></bit-search>
      <bit-filter-menu #type key="type" placeholderText="Type" icon="bwi-list" multiple>
        <bit-filter-option [value]="'login'">Login</bit-filter-option>
        <bit-filter-option [value]="'card'">Card</bit-filter-option>
        <!-- Shares a label with "card". -->
        <bit-filter-option [value]="'card-2'">Card</bit-filter-option>
      </bit-filter-menu>
      <bit-filter-menu #vault key="vault" placeholderText="Vault">
        <bit-filter-option [value]="'mine'">My vault</bit-filter-option>
      </bit-filter-menu>
    </bit-table-toolbar>
  `,
})
class FilterMenuHostComponent {
  readonly type = viewChild.required<FilterMenuComponent>("type");
  readonly vault = viewChild.required<FilterMenuComponent>("vault");
}

describe("BitTableToolbarComponent active filter chips", () => {
  let fixture: ComponentFixture<FilterMenuHostComponent>;
  let host: FilterMenuHostComponent;

  const chips = () =>
    fixture.debugElement
      .queryAll(By.directive(ChipComponent))
      .map((el) => el.componentInstance as ChipComponent);

  const chipLabels = () => chips().map((chip) => chip.label());

  // Scoped to `bit-chip`: every `bit-filter-menu` has its own dismiss button on the hidden
  // wide-toolbar row, and that one clears the whole filter.
  const dismissButtons = () =>
    Array.from(
      fixture.nativeElement.querySelectorAll(
        "bit-chip button[bit-chip-dismiss-button]",
      ) as NodeListOf<HTMLButtonElement>,
    );

  const dismissLabels = () => dismissButtons().map((button) => button.getAttribute("aria-label"));

  const dismiss = (index: number) => dismissButtons()[index].click();

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [FilterMenuHostComponent],
      providers: [
        {
          provide: I18nService,
          useFactory: () =>
            new I18nMockService({
              filters: "Filters",
              clearAll: "Clear all",
              showMore: "Show more",
              showMoreCount: (count?: string) => `Show ${count} more`,
              search: "Search",
              resetSearch: "Reset search",
              removeItem: (name?: string) => `Remove ${name}`,
              // The menu's footer is projected content, so it renders with the chip even
              // though the popover is closed.
              clear: "Clear",
              filtersSelected: (count?: string) => `${count} selected`,
            }),
        },
        { provide: DialogService, useValue: mock<DialogService>() },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(FilterMenuHostComponent);
    host = fixture.componentInstance;
    fixture.detectChanges();
  });

  it("draws a chip per selected option for a multi-select", () => {
    host.type().setValue(["login", "card"]);
    fixture.detectChanges();

    expect(chipLabels()).toEqual(["Login", "Card"]);
  });

  it("counts each selected option toward the trigger's berry", () => {
    const toolbar = fixture.debugElement.query(By.directive(BitTableToolbarComponent))
      .componentInstance as BitTableToolbarComponent;

    host.type().setValue(["login", "card"]);
    host.vault().setValue("mine");
    fixture.detectChanges();

    expect(toolbar.appliedCount()).toBe(3);
  });

  it("leads each chip with the filter's icon", () => {
    host.type().setValue(["login"]);
    fixture.detectChanges();

    expect(chips()[0].startIcon()).toBe("bwi-list");
  });

  it("names each chip's dismiss button with the filter and the option", () => {
    host.type().setValue(["login", "card"]);
    fixture.detectChanges();

    // The chips show only the option name, and the dismiss button is the only focusable node
    // in them, so its name is what identifies the filter to a screen reader.
    expect(dismissLabels()).toEqual(["Remove Type: Login", "Remove Type: Card"]);
  });

  it("spells the filter out in each chip's tooltip", () => {
    host.type().setValue(["login"]);
    fixture.detectChanges();

    const chip = fixture.debugElement.query(By.directive(ChipComponent));
    expect(chip.injector.get(TooltipDirective).tooltipContent()).toBe("Type: Login");
  });

  it("drops only the dismissed option, leaving the filter's other chips", () => {
    host.type().setValue(["login", "card"]);
    fixture.detectChanges();

    dismiss(0);
    fixture.detectChanges();

    expect(chipLabels()).toEqual(["Card"]);
    expect(host.type().isSelected("login")).toBe(false);
    expect(host.type().active()).toBe(true);
  });

  it("keeps each remaining chip's id when an earlier option is dismissed", () => {
    const chipIds = () =>
      (
        fixture.debugElement.query(By.directive(ChipGroupComponent))
          .componentInstance as ChipGroupComponent
      )
        .chips()
        .map((chip) => chip.id);
    host.type().setValue(["login", "card"]);
    fixture.detectChanges();
    const cardId = chipIds()[1];

    dismiss(0);
    fixture.detectChanges();

    expect(chipIds()).toEqual([cardId]);
  });

  it("clears the dismissed option when two selections share a label", () => {
    host.type().setValue(["card", "card-2"]);
    fixture.detectChanges();

    dismiss(1);
    fixture.detectChanges();

    expect(host.type().isSelected("card")).toBe(true);
    expect(host.type().isSelected("card-2")).toBe(false);
  });

  it("keeps one qualified chip for a single-select, cleared as a whole", () => {
    host.vault().setValue("mine");
    fixture.detectChanges();

    expect(chipLabels()).toEqual(["Vault: My vault"]);
    expect(dismissLabels()).toEqual(["Remove Vault: My vault"]);

    dismiss(0);
    fixture.detectChanges();

    expect(chipLabels()).toEqual([]);
    expect(host.vault().active()).toBe(false);
  });

  it("moves focus to the previous chip when the focused last chip is dismissed", () => {
    host.type().setValue(["login", "card"]);
    fixture.detectChanges();

    dismissButtons()[1].focus();
    dismiss(1);
    fixture.detectChanges();

    expect(document.activeElement).toBe(dismissButtons()[0]);
  });

  it("moves focus to the filter button when the only chip is dismissed", () => {
    host.vault().setValue("mine");
    fixture.detectChanges();

    dismissButtons()[0].focus();
    dismiss(0);
    fixture.detectChanges();

    const filterButton = fixture.nativeElement.querySelector("button[bitIconButton]");
    expect(document.activeElement).toBe(filterButton);
  });
});

/** A toolbar inside a real table, so the Customize control has a table to ask. */
@Component({
  imports: [
    BitTableToolbarComponent,
    SearchComponent,
    BitTableV2Component,
    BitColumnComponent,
    BitCellDefDirective,
    BitHeaderCellComponent,
    BitCellComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <bit-table-v2 [tableDef]="table" [stateKey]="key()">
      <bit-table-toolbar>
        <bit-search placeholder="Search"></bit-search>
      </bit-table-toolbar>
      <bit-column>
        <bit-header-cell>Name</bit-header-cell>
        <bit-cell *bitCellDef="table.columns.name; let row">{{ row.name }}</bit-cell>
      </bit-column>
      <bit-column label="Other" [removable]="removable()">
        <bit-header-cell>Other</bit-header-cell>
        <bit-cell *bitCellDef="table.columns.other; let row">{{ row.other }}</bit-cell>
      </bit-column>
    </bit-table-v2>
  `,
})
class RemovableHostComponent {
  readonly key = signal<TableStateKey | undefined>("vaultItems");
  readonly removable = signal(true);
  readonly rows = signal([{ name: "one", other: "two" }]);
  readonly table = defineTable<{ name: string; other: string }>(this.rows);
}

describe("BitTableToolbarComponent customize control", () => {
  let fixture: ComponentFixture<RemovableHostComponent>;
  let host: RemovableHostComponent;
  let dialogService: MockProxy<DialogService>;

  beforeEach(async () => {
    dialogService = mock<DialogService>();

    await TestBed.configureTestingModule({
      imports: [RemovableHostComponent],
      providers: [
        { provide: StateProvider, useClass: StorybookStateProvider },
        {
          provide: I18nService,
          useFactory: () =>
            new I18nMockService({
              filters: "Filters",
              clearAll: "Clear all",
              showMore: "Show more",
              showMoreCount: (count?: string) => `Show ${count} more`,
              search: "Search",
              resetSearch: "Reset search",
              customize: "Customize",
            }),
        },
        { provide: DialogService, useValue: dialogService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(RemovableHostComponent);
    host = fixture.componentInstance;
    fixture.detectChanges();
  });

  const customizeButton = () =>
    fixture.nativeElement.querySelector(
      "[data-testid='customize-columns']",
    ) as HTMLButtonElement | null;

  // These run on a narrow toolbar, where the control is still offered. Only `presentation` and
  // `stateKey` decide, never the width.
  it("offers the control at any width when the table has a removable column and a key", () => {
    expect(customizeButton()).not.toBeNull();
  });

  it("withholds the control when no column is removable", () => {
    host.removable.set(false);
    fixture.detectChanges();

    expect(customizeButton()).toBeNull();
  });

  it("withholds the control when the table has no stateKey", () => {
    host.key.set(undefined);
    fixture.detectChanges();

    expect(customizeButton()).toBeNull();
  });

  it("opens the dialog with the table's togglable columns", () => {
    customizeButton()!.click();

    const [component, config] = dialogService.open.mock.lastCall!;
    const { columns } = config!.data as CustomizeColumnsDialogParams;
    expect(component).toBe(CustomizeColumnsDialogComponent);
    expect(columns.map((c) => [c.name(), c.label()])).toEqual([["other", "Other"]]);
  });
});

/** A toolbar whose filter dialog is driven from outside, as the browser popup drives it. */
@Component({
  imports: [BitTableToolbarComponent, FilterToggleComponent, SearchComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <bit-table-toolbar [(filterDialogOpen)]="open">
      <bit-search placeholder="Search"></bit-search>
      <bit-filter-toggle key="favorites" label="Favorites" icon="bwi-star"></bit-filter-toggle>
      @if (extraFilter()) {
        <bit-filter-toggle key="archive" label="Archive" icon="bwi-archive"></bit-filter-toggle>
      }
    </bit-table-toolbar>
  `,
})
class DialogHostComponent {
  readonly open = signal(false);
  /** Stands in for a chip gated on options that arrive after the dialog is already open. */
  readonly extraFilter = signal(false);
}

describe("BitTableToolbarComponent filter dialog", () => {
  let fixture: ComponentFixture<DialogHostComponent>;
  let host: DialogHostComponent;
  let dialogService: MockProxy<DialogService>;
  let closed: Subject<unknown>;

  const trigger = () =>
    fixture.nativeElement.querySelector("button[bitIconButton]") as HTMLButtonElement;

  /** The filters the toolbar handed the dialog, read as the dialog itself reads them. */
  const dialogFilters = () => {
    const config = dialogService.open.mock.calls[0][1] as { data: FilterDialogParams };
    return config.data.filters().map((filter) => filter.key());
  };

  beforeEach(async () => {
    closed = new Subject<unknown>();
    const ref = mock<DialogRef>();
    // `closed` is declared readonly, and `mock()` auto-stubs it over anything passed in.
    (ref as { closed: Observable<unknown> }).closed = closed.asObservable();
    dialogService = mock<DialogService>();
    dialogService.open.mockReturnValue(ref);

    await TestBed.configureTestingModule({
      imports: [DialogHostComponent],
      providers: [
        {
          provide: I18nService,
          useFactory: () =>
            new I18nMockService({
              filters: "Filters",
              clearAll: "Clear all",
              showMore: "Show more",
              showMoreCount: (count?: string) => `Show ${count} more`,
              search: "Search",
              resetSearch: "Reset search",
              removeItem: (name?: string) => `Remove ${name}`,
            }),
        },
        { provide: DialogService, useValue: dialogService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(DialogHostComponent);
    host = fixture.componentInstance;
    // The width is measured after a render; auto-detect re-renders for it, as the app does.
    fixture.autoDetectChanges();
    await fixture.whenStable();
  });

  it("stays closed until something opens it", () => {
    expect(dialogService.open).not.toHaveBeenCalled();
  });

  it("exposes the chips as an anchor only while they show inline", () => {
    const toolbar = fixture.debugElement.query(By.directive(BitTableToolbarComponent))
      .componentInstance as BitTableToolbarComponent;
    expect(toolbar.filterChips()).toBeUndefined();

    setRowWidth(WIDE);
    fixture.detectChanges();

    const chips = toolbar.filterChips()?.nativeElement;
    expect(chips?.querySelector("bit-filter-toggle")).not.toBeNull();
    expect(chips?.querySelector("#bit-table-toolbar_button_clear-all")).not.toBeNull();
  });

  it("raises the model when the trigger is clicked", () => {
    trigger().click();
    fixture.detectChanges();

    expect(host.open()).toBe(true);
    expect(dialogService.open).toHaveBeenCalledTimes(1);
  });

  it("opens the dialog when the model is raised from outside", () => {
    // The popup restores this from its view cache on load, with no click involved.
    host.open.set(true);
    fixture.detectChanges();

    expect(dialogService.open).toHaveBeenCalledWith(FilterDialogComponent, expect.anything());
  });

  it("hands the dialog a live view of the projected filters", () => {
    host.open.set(true);
    fixture.detectChanges();

    expect(dialogFilters()).toEqual(["favorites"]);

    // A chip gated on async options registers after the restored dialog is already open.
    host.extraFilter.set(true);
    fixture.detectChanges();

    expect(dialogFilters()).toEqual(["favorites", "archive"]);
  });

  it("lowers the model when the dialog closes", () => {
    host.open.set(true);
    fixture.detectChanges();

    closed.next(undefined);
    fixture.detectChanges();

    expect(host.open()).toBe(false);
  });

  it("closes the dialog when the model is lowered from outside", () => {
    host.open.set(true);
    fixture.detectChanges();

    const ref = dialogService.open.mock.results[0].value as DialogRef;
    host.open.set(false);
    fixture.detectChanges();

    expect(ref.close).toHaveBeenCalled();
  });

  it("opens only once while the model stays raised", () => {
    host.open.set(true);
    fixture.detectChanges();

    // An unrelated signal read by the same effect must not reopen the dialog.
    host.extraFilter.set(true);
    fixture.detectChanges();

    expect(dialogService.open).toHaveBeenCalledTimes(1);
  });

  it("leaves the model raised when the host is destroyed with the dialog open", () => {
    host.open.set(true);
    fixture.detectChanges();

    // `CdkDialog` closes its open dialogs as the app tears down. Mistaking that for the user
    // dismissing the dialog would persist `false` and reinstate the defect.
    fixture.destroy();
    closed.next(undefined);

    expect(host.open()).toBe(true);
  });

  it("keeps the dialog open once the filters are shown inline", () => {
    host.open.set(true);
    fixture.detectChanges();

    const ref = dialogService.open.mock.results[0].value as DialogRef;
    setRowWidth(WIDE);
    fixture.detectChanges();

    // Closing here would drop whatever page the user drilled into, and the focus with it: CDK
    // returns focus to the trigger, which is the element that just went away.
    expect(ref.close).not.toHaveBeenCalled();
  });

  it("drops a model raised while the filters are already inline", async () => {
    setRowWidth(WIDE);
    // The toolbar only knows no trigger is coming once the row is measured, which lands in a
    // `document.fonts.ready` continuation.
    await fixture.whenStable();
    fixture.detectChanges();

    host.open.set(true);
    fixture.detectChanges();

    expect(dialogService.open).not.toHaveBeenCalled();
    expect(host.open()).toBe(false);
  });

  it("holds a raised model until the chip row has been measured", async () => {
    // A fresh fixture, wide from its first frame: the one from `beforeEach` has already measured.
    rowWidth = WIDE;
    const restored = TestBed.createComponent(DialogHostComponent);
    restored.componentInstance.open.set(true);
    restored.detectChanges();

    // Unmeasured, the row reports no overflow and so no trigger. Clearing on that would throw
    // away state the measurement is about to justify.
    expect(restored.componentInstance.open()).toBe(true);
    expect(dialogService.open).not.toHaveBeenCalled();

    await restored.whenStable();
    restored.detectChanges();

    expect(restored.componentInstance.open()).toBe(false);
  });
});

/** A `filterOverflow="menu"` toolbar whose "More" menu is driven from outside, as a tour drives it. */
@Component({
  imports: [BitTableToolbarComponent, FilterToggleComponent, SearchComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <bit-table-toolbar filterOverflow="menu" [(filterMenuOpen)]="open" [pinnedFilters]="pinned()">
      <bit-search placeholder="Search"></bit-search>
      <bit-filter-toggle key="favorites" label="Favorites" icon="bwi-star"></bit-filter-toggle>
      <bit-filter-toggle key="archive" label="Archive" icon="bwi-archive"></bit-filter-toggle>
    </bit-table-toolbar>
  `,
})
class MenuHostComponent {
  readonly open = signal(false);
  readonly pinned = signal<readonly string[]>([]);
  readonly toolbar = viewChild.required(BitTableToolbarComponent);
}

describe("BitTableToolbarComponent filter overflow menu", () => {
  let fixture: ComponentFixture<MenuHostComponent>;
  let host: MenuHostComponent;
  let dialogService: MockProxy<DialogService>;
  const originalRect = HTMLElement.prototype.getBoundingClientRect;

  beforeEach(async () => {
    // JSDOM lays nothing out: give each chip a width so the second one overflows the narrow row.
    HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
      const width = this.tagName === "BIT-FILTER-TOGGLE" ? 300 : 0;
      return { ...originalRect.call(this), width } as DOMRect;
    };
    dialogService = mock<DialogService>();

    await TestBed.configureTestingModule({
      imports: [MenuHostComponent],
      providers: [
        {
          provide: I18nService,
          useFactory: () =>
            new I18nMockService({
              filters: "Filters",
              more: "More",
              pinFilters: "Pin filters",
              clearAll: "Clear all",
              search: "Search",
              resetSearch: "Reset search",
              removeItem: (name?: string) => `Remove ${name}`,
            }),
        },
        { provide: DialogService, useValue: dialogService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(MenuHostComponent);
    host = fixture.componentInstance;
    fixture.autoDetectChanges();
    await fixture.whenStable();
  });

  afterEach(() => {
    HTMLElement.prototype.getBoundingClientRect = originalRect;
  });

  it("keeps the fitting chip inline on a narrow toolbar instead of collapsing to the dialog", () => {
    expect(dialogService.open).not.toHaveBeenCalled();
    expect(host.toolbar().filterChip("favorites")()).toBeDefined();
    expect(host.toolbar().filterChip("archive")()).toBeUndefined();
  });

  it("leads the row with the pinned chip and sends the unpinned one it displaces to More", async () => {
    host.pinned.set(["archive"]);
    await fixture.whenStable();

    // Archive, pinned, takes the top row first; Favorites no longer fits beside it.
    expect(host.toolbar().filterChip("archive")()).toBeDefined();
    expect(host.toolbar().filterChip("favorites")()).toBeUndefined();
    const archive = fixture.nativeElement.querySelector("bit-filter-toggle[key=archive]");
    const favorites = fixture.nativeElement.querySelector("bit-filter-toggle[key=favorites]");
    expect(
      archive.compareDocumentPosition(favorites) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    host.open.set(true);
    await fixture.whenStable();
    expect(host.toolbar().filterRow("favorites")()).toBeDefined();
    expect(host.toolbar().filterRow("archive")()).toBeUndefined();
  });

  it("wraps a pinned chip the top row can't fit onto the row beneath", async () => {
    host.pinned.set(["favorites", "archive"]);
    await fixture.whenStable();

    expect(host.toolbar().filterChip("favorites")()).toBeDefined();
    expect(host.toolbar().filterChip("archive")()).toBeDefined();
    const archive = fixture.nativeElement.querySelector("bit-filter-toggle[key=archive]");
    expect(archive.closest("[data-testid=table-toolbar-pinned-row]")).not.toBeNull();
  });

  it("lists the overflowed filter in the More menu and exposes its row while open", async () => {
    host.open.set(true);
    await fixture.whenStable();

    const row = host.toolbar().filterRow("archive")()?.nativeElement;
    expect(row?.textContent).toContain("Archive");
    expect(host.toolbar().filterRow("favorites")()).toBeUndefined();

    // A toggle has no options to drill into, so its row flips it in place.
    row!.click();
    await fixture.whenStable();

    const archive = fixture.debugElement.queryAll(By.directive(FilterToggleComponent))[1]
      .componentInstance as FilterToggleComponent;
    expect(archive.active()).toBe(true);
  });
});

/** A paginated table whose toolbar shows a range label; `rows` drives the range. */
@Component({
  imports: [
    BitTableToolbarComponent,
    BitTablePaginatorComponent,
    BitTableV2Component,
    BitColumnComponent,
    BitCellDefDirective,
    BitHeaderCellComponent,
    BitCellComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <bit-table-v2 [tableDef]="table">
      <bit-table-toolbar [rangeLabel]="rangeLabel"></bit-table-toolbar>
      <bit-column>
        <bit-header-cell>Name</bit-header-cell>
        <bit-cell *bitCellDef="table.columns.name; let row">{{ row.name }}</bit-cell>
      </bit-column>
      <bit-table-paginator [pageSize]="10"></bit-table-paginator>
    </bit-table-v2>
  `,
})
class RangeLabelHostComponent {
  readonly rows = signal([...Array(39).keys()].map((i) => ({ name: `name-${i}` })));
  readonly table = defineTable<{ name: string }>(this.rows);
  readonly rangeLabel = ({ start, end, total }: TableRowRange) =>
    total === 0 ? "0 items" : `${start}–${end} of ${total} items`;
}

describe("BitTableToolbarComponent range label", () => {
  let fixture: ComponentFixture<RangeLabelHostComponent>;

  const count = () =>
    fixture.nativeElement.querySelector("[data-testid='table-toolbar-count']") as HTMLElement;
  const emphasized = () => count().querySelector("span")?.textContent ?? "";

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [RangeLabelHostComponent],
      providers: [
        {
          provide: I18nService,
          useFactory: () => {
            // The labels aren't under test; echo each key back.
            const i18nService = mock<I18nService>();
            i18nService.t.mockImplementation((id: string) => id);
            return i18nService;
          },
        },
        { provide: DialogService, useValue: mock<DialogService>() },
      ],
    }).compileComponents();

    // Wide, so the filter row holding the count lays out rather than collapsing.
    rowWidth = WIDE;
    fixture = TestBed.createComponent(RangeLabelHostComponent);
    fixture.detectChanges();
  });

  it("shows the label for the current page", () => {
    expect(count().textContent?.trim()).toBe("1–10 of 39 items");
  });

  it("emphasizes only the start–end run", () => {
    expect(emphasized()).toBe("1–10");
  });

  it("emphasizes nothing when there are no rows", () => {
    fixture.componentInstance.rows.set([]);
    fixture.detectChanges();

    expect(count().textContent?.trim()).toBe("0 items");
    expect(emphasized()).toBe("");
  });
});
