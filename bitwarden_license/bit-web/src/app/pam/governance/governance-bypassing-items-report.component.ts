import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  OnInit,
  afterNextRender,
  computed,
  inject,
  linkedSignal,
  signal,
  viewChild,
} from "@angular/core";
import { Params, Router, RouterLink } from "@angular/router";
import { lastValueFrom } from "rxjs";

import { IconComponent } from "@bitwarden/angular/vault/components/icon.component";
import { ReportBreach } from "@bitwarden/assets/svg";
import { FileDownloadService } from "@bitwarden/common/platform/abstractions/file-download/file-download.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { ValidationService } from "@bitwarden/common/platform/abstractions/validation.service";
import { CipherId, OrganizationId } from "@bitwarden/common/types/guid";
import { CipherRepromptType } from "@bitwarden/common/vault/enums/cipher-reprompt-type";
import { DIALOG_CIPHER_MENU_ITEMS } from "@bitwarden/common/vault/types/cipher-menu-items";
import { CipherViewLikeUtils } from "@bitwarden/common/vault/utils/cipher-view-like-utils";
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
  DialogService,
  FilterMenuModule,
  IconButtonModule,
  LinkModule,
  SearchModule,
  SectionComponent,
  SkeletonComponent,
  SortFn,
  StatusLockupComponent,
  SvgModule,
  TypographyModule,
  defineTable,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";
import {
  CipherFormConfigService,
  PasswordRepromptService,
  RoutedVaultFilterService,
  VaultItemDialogComponent,
  VaultItemDialogMode,
  VaultItemDialogResult,
  Vfo1TerminologyService,
} from "@bitwarden/vault";
import { HeaderModule } from "@bitwarden/web-vault/app/layouts/header/header.module";
import { AdminConsoleCipherFormConfigService } from "@bitwarden/web-vault/app/vault/org-vault/services/admin-console-cipher-form-config.service";

import type { GatingGapRow, NamedRef } from "./governance";
import { injectGovernanceContext } from "./governance-context";
import {
  CoverageLabels,
  CoverageSummary,
  buildCoverageSummary,
  buildFolderOptions,
  compareCoverageRows,
  deriveCoverageState,
  filterCoverageRows,
} from "./governance-coverage";
import { GovernanceCoverageSummaryComponent } from "./governance-coverage-summary.component";
import { GovernanceExportService } from "./governance-export.service";
import { GovernanceFolderChipsComponent } from "./governance-folder-chips.component";
import { shortId } from "./governance-labels";
import { ACCESS_RULE_FROM_COVERAGE_PARAMS } from "./governance-links";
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
    GovernanceCoverageSummaryComponent,
    GovernanceFolderChipsComponent,
    HeaderModule,
    I18nPipe,
    IconButtonModule,
    IconComponent,
    LinkModule,
    RouterLink,
    SearchModule,
    SectionComponent,
    SkeletonComponent,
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
  private readonly exportService = inject(GovernanceExportService);
  private readonly fileDownloadService = inject(FileDownloadService);
  private readonly context = injectGovernanceContext();
  private readonly passwordRepromptService = inject(PasswordRepromptService);
  private readonly dialogService = inject(DialogService);
  private readonly validationService = inject(ValidationService);
  private readonly logService = inject(LogService);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  /** One item dialog at a time; a second click while one is opening is ignored. */
  private readonly openingItem = signal(false);

  protected readonly links = this.context.links;
  protected readonly fromCoverageParams = ACCESS_RULE_FROM_COVERAGE_PARAMS;

  protected readonly reportBreachSvg = ReportBreach;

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

  protected readonly table = defineTable<GatingGapRow, "actions">(
    computed(() => this.filteredRows()),
  );

  private readonly tableRef =
    viewChild<BitTableV2Component<GatingGapRow, "actions">>(BitTableV2Component);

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

  /** Every metric hidden until the snapshot is there, which is what the skeleton cards need. */
  protected readonly summary = computed<CoverageSummary>(() => {
    const snapshot = this.governance.snapshot();
    return snapshot == null
      ? { gaps: null, gapFolders: null, folders: null, items: null }
      : buildCoverageSummary(snapshot);
  });

  protected readonly viewState = computed(() =>
    deriveCoverageState({
      rows: this.rows(),
      filteredCount: this.filteredRows().length,
      search: this.search(),
      selectedFolderIds: this.selectedFolderIds(),
      rulesTotal: this.governance.snapshot()?.coverage.rules?.total ?? null,
      failed: this.governance.loadFailed(),
    }),
  );

  /** The table shows while the list is read and whenever there is a list; otherwise one empty state. */
  protected readonly showTable = computed(
    () => this.loadingRows() || this.rows() != null || this.governance.loadFailed(),
  );

  /**
   * The summary strip shows its skeleton cards while the list is read, since the state is
   * `unavailable` until the rows arrive. After that it has nothing to say before any rule exists
   * or while the list is hidden.
   */
  protected readonly showSummary = computed(() => {
    const viewStateHasSummary =
      this.viewState() !== "no-rules" &&
      this.viewState() !== "unavailable" &&
      this.viewState() !== "error";
    return this.loadingRows() || viewStateHasSummary;
  });

  private readonly folderOptions = computed(() =>
    buildFolderOptions(this.rows() ?? [], this.labels),
  );

  protected readonly reachableOptions = computed(() =>
    this.folderOptions().filter((option) => option.section === "reachable"),
  );

  protected readonly protectedOptions = computed(() =>
    this.folderOptions().filter((option) => option.section === "protected"),
  );

  protected readonly displayedColumns = computed<ColumnName<GatingGapRow, "actions">[]>(() => [
    "cipherName",
    "ungatedCollections",
    "gatedCollections",
    ...(this.links()?.vault != null ? (["actions"] as const) : []),
  ]);

  /** Nothing to export while the list is read or unavailable, or when the filters leave no row. */
  protected readonly exportDisabled = computed(
    () => this.loadingRows() || this.rows() == null || this.filteredRows().length === 0,
  );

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

  /** Writes the rows on screen, in the order shown, so a search or filter narrows the file too. */
  protected readonly exportCsv = async (): Promise<void> => {
    this.fileDownloadService.download({
      fileName: this.exportService.getBypassingItemsFileName(),
      blobData: this.exportService.getBypassingItemsCsv(this.tableRef()?.sorted() ?? []),
      blobOptions: { type: "text/csv" },
    });
  };

  /**
   * An item opens in the item dialog over this page. Only an item this viewer's vault decrypted
   * opens, and only a caller who can see every shared folder, which is what lets them read it as
   * an administrator.
   */
  protected canOpenItem(row: GatingGapRow): boolean {
    return this.links()?.vault != null && row.cipherName != null;
  }

  /** The edit button, for a viewer who may edit the item; the dialog never opens a form otherwise. */
  protected canEditItem(row: GatingGapRow): boolean {
    return this.canOpenItem(row) && row.canEdit;
  }

  protected typeIcon(row: GatingGapRow): string {
    return (
      DIALOG_CIPHER_MENU_ITEMS.find((menuItem) => menuItem.type === row.type)?.icon ??
      FALLBACK_TYPE_ICON
    );
  }

  /**
   * Opens the item in the vault's item dialog over this page. The dialog does not ask for the
   * master password itself, so an item with reprompt on is gated here, as the vault gates it,
   * before anything of it is shown. The dialog itself falls back to view for a viewer who cannot
   * edit, so `form` is only ever asked for through the edit button.
   */
  protected async openItem(row: GatingGapRow, mode: VaultItemDialogMode): Promise<void> {
    if (this.openingItem()) {
      return;
    }
    this.openingItem.set(true);
    let closed = false;
    let result: VaultItemDialogResult | undefined;
    try {
      // Resolved on first use: it pulls in the policy, collection and cipher reads, which the
      // table has no need of until an item is opened.
      const formConfig = await this.injector
        .get(CipherFormConfigService)
        .buildConfig("edit", row.cipherId as CipherId, row.type ?? undefined);
      const cipher = formConfig.originalCipher;
      if (cipher == null) {
        throw new Error("Access coverage could not read the item to open it.");
      }
      if (
        cipher.reprompt !== CipherRepromptType.None &&
        !(await this.passwordRepromptService.showPasswordPrompt())
      ) {
        return;
      }
      const dialogRef = VaultItemDialogComponent.open(this.dialogService, {
        mode,
        formConfig,
        isAdminConsoleAction: true,
      });
      result = await lastValueFrom(dialogRef.closed, { defaultValue: undefined });
      closed = true;
    } catch (e) {
      this.logService.error(e);
      this.validationService.showError(e);
    } finally {
      // Released as soon as the dialog is gone, so a slow re-read after a save can never leave
      // every item link ignoring clicks.
      this.openingItem.set(false);
    }
    try {
      if (closed) {
        // The dialog writes `?action&itemId` as it switches modes; none of it means anything here.
        await this.router.navigate([], {
          queryParams: { action: null, itemId: null },
          queryParamsHandling: "merge",
          replaceUrl: true,
        });
        await this.afterItemDialog(result);
      }
    } catch (e) {
      this.logService.error(e);
    } finally {
      this.restoreFocus(row, mode);
    }
  }

  /** Not on PremiumUpgrade or a plain close: nothing about the item changed. */
  private async afterItemDialog(result: VaultItemDialogResult | undefined): Promise<void> {
    if (
      result === VaultItemDialogResult.Saved ||
      result === VaultItemDialogResult.Deleted ||
      result === VaultItemDialogResult.Restored
    ) {
      // A save can change which folders an item is in, and so whether it is a gap at all.
      await this.refresh();
    }
  }

  /** Back to the button that opened the dialog, once the rows have rendered. */
  private restoreFocus(row: GatingGapRow, mode: VaultItemDialogMode): void {
    afterNextRender(
      () => {
        const itemLink = `governance_link_item-${row.cipherId}`;
        const ids =
          mode === "form" ? [`governance_button_edit-item-${row.cipherId}`, itemLink] : [itemLink];
        for (const id of ids) {
          const target = this.host.nativeElement.querySelector<HTMLElement>(`[id="${id}"]`);
          if (target != null) {
            target.focus();
            return;
          }
        }
      },
      { injector: this.injector },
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

  /** The login username (or the type's own subtitle) shown under the item name, when there is one. */
  protected itemSubtitle(row: GatingGapRow): string | null {
    return row.iconCipher == null
      ? null
      : (CipherViewLikeUtils.subtitle(row.iconCipher, this.i18nService) ?? null) || null;
  }

  protected itemLabel(row: GatingGapRow): string {
    return (
      row.cipherName ?? this.i18nService.t("pamGovernanceUnknownItemRef", shortId(row.cipherId))
    );
  }
}
