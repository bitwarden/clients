import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
  viewChild,
} from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { ActivatedRoute } from "@angular/router";
import { map } from "rxjs";

import { IconComponent } from "@bitwarden/angular/vault/components/icon.component";
import { NoResults, Party, ReportBreach } from "@bitwarden/assets/svg";
import { FileDownloadService } from "@bitwarden/common/platform/abstractions/file-download/file-download.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { OrganizationId } from "@bitwarden/common/types/guid";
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
  FilterMenuModule,
  IconButtonModule,
  IconModule,
  LinkModule,
  SearchModule,
  SectionHeaderComponent,
  SortFn,
  StatusLockupComponent,
  SvgModule,
  ToastService,
  TypographyModule,
  defineTable,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";
import { RoutedVaultFilterService } from "@bitwarden/vault";
import { HeaderModule } from "@bitwarden/web-vault/app/layouts/header/header.module";
import { AdminConsoleCipherFormConfigService } from "@bitwarden/web-vault/app/vault/org-vault/services/admin-console-cipher-form-config.service";

import { CoverageExportService } from "./coverage-export.service";
import { CoverageFolderChipsComponent } from "./coverage-folder-chips.component";
import {
  CoverageFilters,
  CoverageFolder,
  CoverageGapRow,
  CoverageLabels,
  compareCoverageRows,
  coverageFolderOptions,
  matchesCoverageFilters,
  shortId,
} from "./coverage-gaps";
import { CoverageItemEditService } from "./coverage-item-edit.service";
import { CoverageTableSkeletonComponent } from "./coverage-table-skeleton.component";
import { CoverageService } from "./coverage.service";

/** The key under which the table adopts the toolbar's search box. */
const SEARCH_KEY = "search";
/** The shared folder menu's `key`, and its property in the table's filter values. */
const FOLDERS_KEY = "folders";

type LoadState = "loading" | "loaded" | "error";

/** Columns with no field of their own on the row. */
type CoverageColumn = "ungatedFolders" | "gatedFolders" | "actions";

/** Which message the table shows when no rows render. */
export type CoverageEmptyState = "error" | "no-rules" | "no-gaps" | "no-search" | "no-filter";

/**
 * The Admin Console's Coverage page, labelled "Overview", at `overview`: every item an enabled
 * access rule governs in one shared folder that members can still open, without a request, through
 * another. Search, a shared folder filter and an alphabetical sort narrow the list. An editable
 * item opens in the Admin Console's edit dialog, and the rows on screen export to CSV. The page
 * reads when it opens and after an edit, never on its own.
 */
@Component({
  selector: "app-pam-coverage-page",
  templateUrl: "./coverage-page.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  // On the component, not the route: the form config reads the organization off this route.
  providers: [
    CoverageItemEditService,
    AdminConsoleCipherFormConfigService,
    RoutedVaultFilterService,
  ],
  imports: [
    AsyncActionsModule,
    BitCellComponent,
    BitCellDefDirective,
    BitColumnComponent,
    BitHeaderCellComponent,
    BitTableToolbarComponent,
    BitTableV2Component,
    ButtonModule,
    CoverageFolderChipsComponent,
    CoverageTableSkeletonComponent,
    FilterMenuModule,
    HeaderModule,
    I18nPipe,
    IconButtonModule,
    IconComponent,
    IconModule,
    LinkModule,
    SearchModule,
    SectionHeaderComponent,
    StatusLockupComponent,
    SvgModule,
    TypographyModule,
  ],
})
export class CoveragePageComponent implements OnInit {
  private readonly coverage = inject(CoverageService);
  private readonly itemEdit = inject(CoverageItemEditService);
  private readonly exportService = inject(CoverageExportService);
  private readonly fileDownloadService = inject(FileDownloadService);
  private readonly i18nService = inject(I18nService);
  private readonly toastService = inject(ToastService);
  private readonly route = inject(ActivatedRoute);

  /** `requireSync` holds, since `params` emits its current value on subscribe. */
  private readonly organizationId = toSignal(
    this.route.params.pipe(map((params) => params.organizationId as OrganizationId)),
    { requireSync: true },
  );

  protected readonly reportBreachSvg = ReportBreach;
  protected readonly partySvg = Party;
  protected readonly noResultsSvg = NoResults;

  protected readonly state = signal<LoadState>("loading");
  protected readonly rows = signal<CoverageGapRow[]>([]);
  /** True once a read with no gaps finds the organization has no access rule at all. */
  private readonly noRules = signal(false);

  protected readonly table = defineTable<CoverageGapRow, CoverageColumn>(this.rows);
  private readonly tableRef =
    viewChild<BitTableV2Component<CoverageGapRow, CoverageColumn, CoverageFilters>>(
      BitTableV2Component,
    );

  protected readonly labels: CoverageLabels = {
    item: (row) =>
      row.cipherName ?? this.i18nService.t("pamCoverageUnknownItem", shortId(row.cipherId)),
    folder: (folder) => this.folderLabel(folder),
  };

  protected readonly filter = (row: CoverageGapRow, values: CoverageFilters) =>
    matchesCoverageFilters(row, values, this.labels);

  /** Lets the table count each folder option in one pass; `filter` matches any picked folder. */
  protected readonly optionValues = {
    [FOLDERS_KEY]: (row: CoverageGapRow) =>
      [...row.ungatedFolders, ...row.gatedFolders].map((folder) => folder.id),
  };

  protected readonly sortByItem: SortFn = (a: CoverageGapRow, b: CoverageGapRow) =>
    compareCoverageRows(a, b, this.labels);

  protected readonly folderOptions = computed(() =>
    coverageFolderOptions(this.rows(), this.labels),
  );

  /** The trimmed search text, read back off the box the table adopted. */
  protected readonly search = computed(() => {
    return (this.tableRef()?.filterValues().search ?? "").trim();
  });

  protected readonly emptyState = computed<CoverageEmptyState>(() => {
    if (this.state() === "error") {
      return "error";
    }
    if (this.rows().length === 0) {
      return this.noRules() ? "no-rules" : "no-gaps";
    }
    const folders = this.tableRef()?.filterValues().folders ?? [];
    return folders.length > 0 ? "no-filter" : "no-search";
  });

  ngOnInit(): void {
    void this.load();
  }

  protected readonly load = async (): Promise<void> => {
    this.state.set("loading");
    await this.read();
  };

  /**
   * Re-reads behind the table rather than swapping it for the skeleton, so the search, the folder
   * filter and the sort the admin set survive an edit.
   */
  private async read(): Promise<void> {
    try {
      const rows = await this.coverage.loadGaps(this.organizationId());
      this.noRules.set(rows.length === 0 && !(await this.hasAccessRules()));
      this.rows.set(rows);
      this.state.set("loaded");
    } catch {
      // Dropped on purpose: the error may carry vault data, which must not be logged.
      this.rows.set([]);
      this.state.set("error");
    }
  }

  /**
   * No gaps can mean no rules at all. A failed check reads as "has rules", so the page falls back to
   * the plain "No coverage gaps" message rather than failing.
   */
  private async hasAccessRules(): Promise<boolean> {
    try {
      return await this.coverage.hasAccessRules(this.organizationId());
    } catch {
      // Dropped on purpose, like a failed gaps read.
      return true;
    }
  }

  /**
   * Opens the edit dialog. Each save may close the gap, so the list is read again right away, behind
   * the open dialog, and one toast says where the item stands: still a gap, no longer a gap, or no
   * longer a gap only because it left every controlled folder. The form's own "Item saved" toast is
   * off, so this is the only one.
   */
  protected readonly editItem = async (row: CoverageGapRow): Promise<void> => {
    if (!row.canEdit || row.cipher == null) {
      return;
    }
    // Named up front: once the gap closes, the row is gone.
    const name = this.labels.item(row);
    await this.itemEdit.edit(
      row.cipher,
      row.gatedFolders.map((folder) => folder.id),
      (controlled) => void this.reportSave(row.cipherId, name, controlled),
    );
  };

  private async reportSave(cipherId: string, name: string, controlled: boolean): Promise<void> {
    await this.read();
    if (this.state() !== "loaded") {
      // The re-read failed, so where the item stands is unknown; say only that it saved.
      this.toastService.showToast({
        variant: "success",
        message: this.i18nService.t("editedItem"),
      });
      return;
    }
    const title = this.i18nService.t("editedItem");
    if (this.rows().some((r) => r.cipherId === cipherId)) {
      this.toastService.showToast({
        variant: "info",
        title,
        message: this.i18nService.t("pamCoverageGapNotClosed", name),
      });
    } else if (controlled) {
      this.toastService.showToast({
        variant: "success",
        title,
        message: this.i18nService.t("pamCoverageGapClosed", name),
      });
    } else {
      this.toastService.showToast({
        variant: "warning",
        title,
        message: this.i18nService.t("pamCoverageGapClosedUngated", name),
      });
    }
  }

  /** The rows on screen, after search and the folder filter, in the order the table shows them. */
  protected readonly exportCsv = async (): Promise<void> => {
    const rows = this.tableRef()?.sorted() ?? [];
    this.fileDownloadService.download({
      fileName: this.exportService.getFileName(),
      blobData: this.exportService.getCsv(rows, this.labels),
      blobOptions: { type: "text/csv" },
    });
  };

  /** Disabled while there is nothing on screen to export. */
  protected readonly exportDisabled = computed(
    () => this.state() !== "loaded" || (this.tableRef()?.sorted().length ?? 0) === 0,
  );

  /** A stable function, so the folder chips' input does not change on every pass. */
  protected readonly folderLabel = (folder: CoverageFolder): string =>
    folder.name ?? this.i18nService.t("pamCoverageUnknownSharedFolder", shortId(folder.id));

  /** The username for a login, and the like for other types, as the vault table shows it. */
  protected subtitle(row: CoverageGapRow): string | undefined {
    return row.cipher == null
      ? undefined
      : CipherViewLikeUtils.subtitle(row.cipher, this.i18nService);
  }

  /** A folder chip narrows the table to that folder, through the same control as the menu. */
  protected readonly filterByFolder = (folder: CoverageFolder): void =>
    this.setFilter(FOLDERS_KEY, [folder.id]);

  /** Clears through the controls the table adopted, so the box and the menu empty too. */
  protected readonly clearSearch = (): void => this.setFilter(SEARCH_KEY, "");

  protected readonly clearFilters = (): void => {
    this.setFilter(SEARCH_KEY, "");
    this.setFilter(FOLDERS_KEY, []);
  };

  private setFilter(key: string, value: unknown): void {
    this.tableRef()
      ?.filterControls()
      .find((control) => control.key() === key)
      ?.setValue(value);
  }
}
