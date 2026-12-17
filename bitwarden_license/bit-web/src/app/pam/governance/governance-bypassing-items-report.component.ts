import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  linkedSignal,
  viewChild,
} from "@angular/core";
import { Params, RouterLink } from "@angular/router";

import { IconComponent } from "@bitwarden/angular/vault/components/icon.component";
import { AccountWarning, NoResults, Party } from "@bitwarden/assets/svg";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { OrganizationId } from "@bitwarden/common/types/guid";
import { DIALOG_CIPHER_MENU_ITEMS } from "@bitwarden/common/vault/types/cipher-menu-items";
import {
  AsyncActionsModule,
  BitCellComponent,
  BitCellDefDirective,
  BitColumnComponent,
  BitHeaderCellComponent,
  BitTableToolbarComponent,
  BitTableV2Component,
  ButtonModule,
  ColumnName,
  FilterMenuModule,
  IconButtonModule,
  LinkModule,
  SearchModule,
  SectionComponent,
  SectionHeaderComponent,
  SortFn,
  StatusLockupComponent,
  SvgModule,
  TypographyModule,
  defineTable,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";
import {
  CipherFormConfigService,
  RoutedVaultFilterService,
  Vfo1TerminologyService,
} from "@bitwarden/vault";
import { HeaderModule } from "@bitwarden/web-vault/app/layouts/header/header.module";
import { AdminConsoleCipherFormConfigService } from "@bitwarden/web-vault/app/vault/org-vault/services/admin-console-cipher-form-config.service";

import type { GatingGapRow, NamedRef } from "./governance";
import { injectGovernanceContext } from "./governance-context";
import {
  CoverageLabels,
  buildFolderOptions,
  compareCoverageRows,
  deriveCoverageState,
  filterCoverageRows,
} from "./governance-coverage";
import { GovernanceFolderChipsComponent } from "./governance-folder-chips.component";
import { shortId } from "./governance-labels";
import { GovernanceService } from "./governance.service";

/** The key under which the table adopts the toolbar's search box in its filter values. */
const SEARCH_FILTER_KEY = "search";

/** The `key` of the shared-folder filter menu, which is also its property in the table's filter values. */
const FOLDER_FILTER_KEY = "shared-folders";

/** Shown in place of the favicon when the item has no type to take a glyph from. */
const FALLBACK_TYPE_ICON = "bwi-globe";

/**
 * The coverage report behind the "items governed through one shared folder but not another"
 * finding: a summary strip, then each item an enabled rule gates in one shared folder and leaves
 * open in another, with the shared folders it is reachable through and protected in and the
 * governing rules. Search and a shared-folder filter narrow the rows, and the table, the sort and
 * the export all read the same narrowed rows. The page shows one state at a time, derived from the
 * snapshot and the filters. The page loads its own data when it opens, and the list makes the
 * server read every item. A viewer who cannot see the list sees one empty state and nothing says why.
 */
@Component({
  selector: "app-governance-bypassing-items-report",
  templateUrl: "./governance-bypassing-items-report.component.html",
  imports: [
    AsyncActionsModule,
    BitCellComponent,
    BitCellDefDirective,
    BitColumnComponent,
    BitHeaderCellComponent,
    BitTableToolbarComponent,
    BitTableV2Component,
    ButtonModule,
    FilterMenuModule,
    GovernanceFolderChipsComponent,
    HeaderModule,
    I18nPipe,
    IconButtonModule,
    IconComponent,
    LinkModule,
    RouterLink,
    SearchModule,
    SectionComponent,
    SectionHeaderComponent,
    StatusLockupComponent,
    SvgModule,
    TypographyModule,
  ],
  // On the component, not the route: `RoutedVaultFilterService`, which the form config reads the
  // organization from, needs this page's `ActivatedRoute`.
  providers: [
    RoutedVaultFilterService,
    AdminConsoleCipherFormConfigService,
    { provide: CipherFormConfigService, useExisting: AdminConsoleCipherFormConfigService },
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GovernanceBypassingItemsReportComponent implements OnInit {
  private readonly i18nService = inject(I18nService);
  private readonly terminology = inject(Vfo1TerminologyService);
  private readonly governance = inject(GovernanceService);
  private readonly context = injectGovernanceContext();

  protected readonly links = this.context.links;

  protected readonly noResultsSvg = NoResults;
  protected readonly partySvg = Party;
  protected readonly accountWarningSvg = AccountWarning;

  protected readonly reachableTile = { icon: "bwi-collection-shared", variant: "warning" } as const;
  protected readonly protectedTile = { icon: "bwi-encrypted", variant: "success" } as const;

  protected readonly rows = computed(() => this.governance.snapshot()?.gatingGaps?.rows ?? null);

  protected readonly loadingRows = computed(
    () => this.governance.detailLoading() && this.rows() == null,
  );

  /**
   * The search text. The search box keeps its own value and the table adopts it, so this follows
   * the table's filter values.
   */
  protected readonly search = linkedSignal(() => {
    const value = this.tableRef()?.filterValues()[SEARCH_FILTER_KEY];
    return typeof value === "string" ? value : "";
  });

  protected readonly table = defineTable<GatingGapRow, never>(computed(() => this.filteredRows()));

  private readonly tableRef =
    viewChild<BitTableV2Component<GatingGapRow, never>>(BitTableV2Component);

  /**
   * The shared folders picked in the filter menu. The menu keeps its own value and registers it
   * with the table, so this follows the table's filter values and can also be set directly.
   */
  protected readonly selectedFolderIds = linkedSignal<ReadonlySet<string>>(() => {
    const value = this.tableRef()?.filterValues()[FOLDER_FILTER_KEY];
    return new Set(
      Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : [],
    );
  });

  private readonly labels: CoverageLabels = {
    item: (row) => this.itemLabel(row),
    folder: (ref) => this.collectionLabel(ref),
  };

  /** Rows the search and the folder filter leave. The table, its sort and the export all read these. */
  protected readonly filteredRows = computed(() =>
    filterCoverageRows(
      this.rows() ?? [],
      { search: this.search(), selectedFolderIds: this.selectedFolderIds() },
      this.labels,
    ),
  );

  protected readonly viewState = computed(() =>
    deriveCoverageState({
      rows: this.rows(),
      filteredCount: this.filteredRows().length,
      search: this.search(),
      selectedFolderIds: this.selectedFolderIds(),
    }),
  );

  /** The table shows while the list is read and whenever there is a list; otherwise one empty state. */
  protected readonly showTable = computed(() => this.loadingRows() || this.rows() != null);

  private readonly folderOptions = computed(() =>
    buildFolderOptions(this.rows() ?? [], this.labels),
  );

  protected readonly reachableOptions = computed(() =>
    this.folderOptions().filter((option) => option.section === "reachable"),
  );

  protected readonly protectedOptions = computed(() =>
    this.folderOptions().filter((option) => option.section === "protected"),
  );

  protected readonly displayedColumns = computed<ColumnName<GatingGapRow, never>[]>(() => [
    "cipherName",
    "ungatedCollections",
    "gatedCollections",
    "rules",
  ]);

  /**
   * Ascending only: the table negates a column's sort function for a descending sort, which
   * inverts both the protected-first grouping and the alphabetical order.
   */
  protected readonly sortByItem: SortFn = (a: GatingGapRow, b: GatingGapRow) =>
    compareCoverageRows(a, b, this.labels);

  /** Clears the search box through the control the table adopted, so the box empties too. */
  protected readonly clearSearch = (): void => {
    this.setFilter(SEARCH_FILTER_KEY, "");
  };

  protected readonly clearAllFilters = (): void => {
    this.setFilter(SEARCH_FILTER_KEY, "");
    this.setFilter(FOLDER_FILTER_KEY, []);
  };

  private setFilter(key: string, value: unknown): void {
    this.tableRef()
      ?.filterControls()
      .find((control) => control.key() === key)
      ?.setValue(value);
  }

  protected readonly refresh = async (): Promise<void> => {
    await this.governance.load(this.context.organizationId as OrganizationId);
  };

  ngOnInit(): void {
    void this.governance.load(this.context.organizationId as OrganizationId);
  }

  protected typeIcon(row: GatingGapRow): string {
    return (
      DIALOG_CIPHER_MENU_ITEMS.find((menuItem) => menuItem.type === row.type)?.icon ??
      FALLBACK_TYPE_ICON
    );
  }

  /**
   * Where a shared folder chip opens, or `null` when the viewer cannot open it. The vault still
   * reads a different query parameter per terminology setting, so this asks the service.
   */
  protected readonly folderLink = (
    ref: NamedRef,
  ): { route: string[]; queryParams: Params } | null => {
    const vault = this.links()?.vault;
    return vault == null || ref.name == null
      ? null
      : { route: vault, queryParams: this.terminology.collectionQueryParams(ref.id) };
  };

  /** The folder text as a stable function, so the chips' input does not change on every pass. */
  protected readonly folderLabel = (ref: NamedRef): string => this.collectionLabel(ref);

  /**
   * A name the viewer cannot resolve (an item they never held, a collection they cannot read)
   * becomes a neutral label that carries the first group of the id, so two unnamed rows stay
   * distinguishable and the label is stable across reloads.
   */
  protected collectionLabel(ref: NamedRef): string {
    return ref.name ?? this.i18nService.t("pamGovernanceUnknownSharedFolderRef", shortId(ref.id));
  }

  protected itemLabel(row: GatingGapRow): string {
    return (
      row.cipherName ?? this.i18nService.t("pamGovernanceUnknownItemRef", shortId(row.cipherId))
    );
  }

  protected ruleLabel(ref: NamedRef): string {
    return ref.name ?? this.i18nService.t("pamGovernanceUnknownRuleRef", shortId(ref.id));
  }
}
