// FIXME(https://bitwarden.atlassian.net/browse/CL-1062): `OnPush` components should not use mutable properties
/* eslint-disable @bitwarden/components/enforce-readonly-angular-properties */
import { LiveAnnouncer } from "@angular/cdk/a11y";
import { CommonModule } from "@angular/common";
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  Injector,
  isDevMode,
  linkedSignal,
  viewChild,
} from "@angular/core";
import { takeUntilDestroyed, toObservable, toSignal } from "@angular/core/rxjs-interop";
import { FormsModule } from "@angular/forms";
import { Router } from "@angular/router";
import { catchError, distinctUntilChanged, filter, map, of, skip, Subject, switchMap } from "rxjs";

import { JslibModule } from "@bitwarden/angular/jslib.module";
import { WINDOW } from "@bitwarden/angular/services/injection-tokens";
import { DeactivatedOrg } from "@bitwarden/assets/svg";
import { CollectionView } from "@bitwarden/common/admin-console/models/collections";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { CipherId } from "@bitwarden/common/types/guid";
import { CipherType } from "@bitwarden/common/vault/enums";
import { FolderView } from "@bitwarden/common/vault/models/view/folder.view";
import {
  CipherViewLike,
  CipherViewLikeUtils,
} from "@bitwarden/common/vault/utils/cipher-view-like-utils";
import {
  BitCellComponent,
  BitCellDefDirective,
  BitColumnComponent,
  BitHeaderCellComponent,
  BitRowGroupComponent,
  BitTableToolbarComponent,
  BitTableV2Component,
  ButtonModule,
  ChipFilterOption,
  CollapseOnScrollDirective,
  CompactModeService,
  countOptions,
  defineTable,
  FilterMenuModule,
  FilterOptionNode,
  IconButtonModule,
  IconComponent,
  IconTileOptions,
  ScrollCollapseSourceDirective,
  SearchModule,
  StatusLockupComponent,
  SvgComponent,
  TypographyModule,
} from "@bitwarden/components";
import {
  EmptyVaultComponent,
  folderValues,
  hasMultipleVaults,
  matchesFolder,
  matchesSharedFolder,
  matchesType,
  matchesVault,
  NO_FOLDER,
  organizationNameForScope,
  OrgIconDirective,
  sharedFolderValues,
  VAULT_ITEM_FILTER,
  type VaultItemFilter,
  type VaultItemFilterOption,
  type VaultItemsTableFilters,
  VaultNavService,
  VaultScopeType,
  Vfo1I18nPipe,
  Vfo1IconPipe,
} from "@bitwarden/vault";

import BrowserPopupUtils from "../../../../../platform/browser/browser-popup-utils";
import { ImportUpgradeNavigationService } from "../../../../../tools/popup/settings/import/import-upgrade-navigation.service";
import { VaultPopupAutofillService } from "../../../services/vault-popup-autofill.service";
import { VaultPopupItemsService } from "../../../services/vault-popup-items.service";
import { VaultPopupListFiltersService } from "../../../services/vault-popup-list-filters.service";
import { VaultPopupListTableFiltersService } from "../../../services/vault-popup-list-table-filters.service";
import {
  VaultPopupListTableService,
  VaultTableRow,
} from "../../../services/vault-popup-list-table.service";
import { VaultPopupLoadingService } from "../../../services/vault-popup-loading.service";
import { VaultPopupScrollPositionService } from "../../../services/vault-popup-scroll-position.service";
import { VaultPopupSectionService } from "../../../services/vault-popup-section.service";
import { VaultPopupTourService } from "../../../services/vault-popup-tour.service";
import { VaultQuickFilterSettingsService } from "../../../services/vault-quick-filter-settings.service";
import { collectionOptionsInScope, folderOptionsInScope } from "../../../utils/filter-options";
import { PopupCipherViewLike } from "../../../views/popup-cipher.view";
import { ItemCopyActionsComponent } from "../item-copy-action/item-copy-actions.component";
import { ItemMoreOptionsComponent } from "../item-more-options/item-more-options.component";
import { VaultFiltersTourComponent } from "../vault-filters-tour/vault-filters-tour.component";
import { VAULT_ROW_ICON, VaultRowIcon } from "../vault-row-slots/vault-row-icon.token";
import { VaultRowSubtitleComponent } from "../vault-row-slots/vault-row-subtitle.component";

/** Collects every value in a {@link FilterOptionNode} subtree, depth-first. */
function subtreeValues(nodes: readonly FilterOptionNode<string>[]): string[] {
  return nodes.flatMap((n) => [n.value, ...subtreeValues(n.options ?? [])]);
}

/** The built-in chips' selection keys. A contributed filter's key must differ. */
const BUILT_IN_FILTER_KEYS: ReadonlySet<string> = new Set([
  "cipherType",
  "organization",
  "collection",
  "folder",
  "search",
]);

/**
 * The host's contributed filter, or `null` when its key matches a built-in chip key. Throws in dev
 * mode instead.
 */
function contributedFilter(filter: VaultItemFilter | null): VaultItemFilter | null {
  if (filter == null || !BUILT_IN_FILTER_KEYS.has(filter.key)) {
    return filter;
  }
  if (isDevMode()) {
    throw new Error(`VAULT_ITEM_FILTER key "${filter.key}" matches a built-in popup filter key.`);
  }
  return null;
}

/** The leading icon of a folder row, matching the My folders trigger. */
const FOLDER_ICON_TILE: IconTileOptions = { icon: "bwi-folder" };

/** The leading icon of a shared folder row, matching the Shared folders trigger. */
const COLLECTION_ICON_TILE: IconTileOptions = { icon: "bwi-shared-folder" };

@Component({
  selector: "app-vault-popup-list-table",
  templateUrl: "vault-popup-list-table.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    // Forward height through to the `height="fill"` table so it can size to a bounded parent
    // (e.g. the popup-page scroll area). Without this the host collapses to 0 and no rows show.
    // The negative margins cancel `popup-page`'s scroll-region padding so the toolbar's bottom
    // border reaches the popup edges.
    class:
      "tw-flex tw-flex-col tw-flex-1 tw-min-h-0 -tw-mx-3 -tw-mt-3 -tw-mb-2.5 bit-compact:-tw-mx-2 bit-compact:-tw-mt-2 bit-compact:-tw-mb-1.5",
  },
  imports: [
    CommonModule,
    FormsModule,
    JslibModule,
    BitTableV2Component,
    BitColumnComponent,
    BitHeaderCellComponent,
    BitCellComponent,
    BitCellDefDirective,
    BitRowGroupComponent,
    BitTableToolbarComponent,
    VaultFiltersTourComponent,
    ScrollCollapseSourceDirective,
    CollapseOnScrollDirective,
    FilterMenuModule,
    IconButtonModule,
    IconComponent,
    SearchModule,
    StatusLockupComponent,
    SvgComponent,
    TypographyModule,
    EmptyVaultComponent,
    ItemCopyActionsComponent,
    ItemMoreOptionsComponent,
    VaultRowSubtitleComponent,
    OrgIconDirective,
    Vfo1I18nPipe,
    Vfo1IconPipe,
    ButtonModule,
  ],
})
export class VaultPopupListTableComponent {
  private readonly vaultPopupLoadingService = inject(VaultPopupLoadingService);
  private readonly vaultPopupAutofillService = inject(VaultPopupAutofillService);
  private readonly vaultPopupSectionService = inject(VaultPopupSectionService);
  private readonly compactModeService = inject(CompactModeService);
  private readonly configService = inject(ConfigService);
  private readonly importUpgradeNavigationService = inject(ImportUpgradeNavigationService);
  private readonly router = inject(Router);
  protected readonly listTableService = inject(VaultPopupListTableService);
  private readonly vaultPopupItemsService = inject(VaultPopupItemsService);
  private readonly listFiltersService = inject(VaultPopupListTableFiltersService);
  private readonly listFilterVisibilityService = inject(VaultPopupListFiltersService);
  private readonly accountService = inject(AccountService);
  private readonly vaultNavService = inject(VaultNavService);
  private readonly vaultTourService = inject(VaultPopupTourService);

  /** Focusing the search inside a restored collapse would hold it open (`bitCollapseOnScroll`). */
  protected readonly autofocusSearch = !inject(VaultPopupScrollPositionService).restoresCollapse();

  /** Whether the page is narrowed to a single vault, which drops the organization chip. */
  protected readonly vaultSelected = computed(
    () => this.listTableService.vaultScope().type !== VaultScopeType.AllItems,
  );
  private readonly liveAnnouncer = inject(LiveAnnouncer);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly i18nService = inject(I18nService);
  private readonly window = inject<Window>(WINDOW);

  /** The host's contributed filter chip. Unprovided, the table has no such chip. */
  protected readonly itemFilter = contributedFilter(inject(VAULT_ITEM_FILTER, { optional: true }));

  /** The host's icon after a row's name. Unprovided, rows show no extra icon. */
  protected readonly rowIcon: VaultRowIcon | null = inject(VAULT_ROW_ICON, { optional: true });

  /** The projected `bit-table-v2`, used to seed and observe chip selections. */
  private readonly tableEl = viewChild(BitTableV2Component);

  /** The projected toolbar, once rendered, for the filters tour to anchor to. */
  protected readonly toolbar = viewChild(BitTableToolbarComponent);

  /** The stored open or collapsed choice; `undefined` until it has loaded. Open when never set. */
  private readonly storedFilterVisibility = toSignal(
    this.listFilterVisibilityService.filterVisibilityState$.pipe(map((visible) => visible ?? true)),
  );

  /** `undefined` until the flag and the setting have resolved. */
  private readonly quickFiltersEnabled = toSignal(inject(VaultQuickFilterSettingsService).enabled$);

  protected readonly labeledFilterRow = computed(() => this.quickFiltersEnabled() === true);

  /**
   * Whether the toolbar can render without guessing: the layout is known, and for the labeled row
   * so is whether the user left it open. The legacy layout doesn't use the stored choice, so it
   * doesn't wait for it.
   */
  protected readonly filterLayoutReady = computed(() => {
    const enabled = this.quickFiltersEnabled();
    return enabled === false || (enabled === true && this.storedFilterVisibility() !== undefined);
  });

  /** Whether the filter row under the search is open, as the user last left it. */
  private readonly filtersExpanded = linkedSignal(() => this.storedFilterVisibility() ?? true);

  /** The tour can hold the row open without overwriting the user's stored choice. */
  protected readonly showFilterRow = computed(
    () => this.filtersExpanded() || this.vaultTourService.filterRowHeldOpen(),
  );

  protected setFiltersExpanded(expanded: boolean) {
    this.vaultTourService.filterRowHeldOpen.set(false);
    this.filtersExpanded.set(expanded);
    void this.listFilterVisibilityService.updateFilterVisibility(expanded);
  }

  protected readonly CipherViewLikeUtils = CipherViewLikeUtils;

  protected readonly deactivatedIcon = DeactivatedOrg;

  protected readonly suspendedIconTile: IconTileOptions = {
    icon: "bwi-exclamation-triangle",
    variant: "warning",
    emphasis: "bold",
  };

  protected searchText: string = "";
  private readonly searchText$ = new Subject<string>();

  protected readonly loading = toSignal(this.vaultPopupLoadingService.loading$, {
    initialValue: true,
  });

  protected readonly hasSearchText = toSignal(this.listTableService.hasSearchText$, {
    initialValue: false,
  });

  /**
   * Whether the account has any active items at all, ignoring search/filters — distinguishes a
   * genuinely empty vault from a search/filter that matched nothing, for the empty slot below.
   */
  protected readonly hasItems = toSignal(this.listTableService.hasItems$, { initialValue: false });

  /** The account's vaults, which name the scoped vault and say whether there's more than one. */
  private readonly nav = toSignal(
    this.accountService.activeAccount$.pipe(
      getUserId,
      switchMap((userId) => this.vaultNavService.viewModel$(userId)),
    ),
  );

  /** The scoped organization's name, for the empty state's "No items in {org}" copy. */
  protected readonly scopedOrganizationName = computed(() =>
    organizationNameForScope(this.listTableService.vaultScope(), this.nav()),
  );

  /** Whether the account has more than one vault, which pluralizes the empty state's copy. */
  protected readonly hasMultipleVaults = computed(() => hasMultipleVaults(this.nav()));

  /** Whether the vault in view is suspended, by route scope or by chip. */
  protected readonly showDeactivatedOrg = toSignal(this.listTableService.suspendedVault$, {
    initialValue: false,
  });

  private readonly allRows = toSignal(this.listTableService.rows$, {
    initialValue: [] as VaultTableRow[],
  });

  protected readonly rows = computed(() => (this.showDeactivatedOrg() ? [] : this.allRows()));

  protected readonly table = defineTable<VaultTableRow, "name">(this.rows);

  /**
   * Row-level filter predicate passed to `bit-table-v2 [filter]`
   */
  protected readonly filterPredicate = (
    row: VaultTableRow,
    values: {
      cipherType?: CipherType | null;
      organization?: string[];
      collection?: string[];
      folder?: string[];
      [contributedKey: string]: unknown;
    },
  ): boolean =>
    matchesType(row.cipher, values.cipherType) &&
    matchesVault(row.cipher, values.organization) &&
    matchesSharedFolder(row.cipher, values.collection) &&
    matchesFolder(row.cipher, values.folder) &&
    this.matchesContributedFilter(row.cipher, this.contributedSelection(values));

  /** The contributed chip's selected option IDs in `values`, keyed by the filter's own key. */
  private contributedSelection(values: Record<string, unknown>): string[] | undefined {
    return this.itemFilter == null
      ? undefined
      : (values[this.itemFilter.key] as string[] | undefined);
  }

  /**
   * Whether the cipher is among any selected contributed option's matches: OR within the chip, AND
   * with the others. Unresolved matches let every row pass, and so does an option the provider does
   * not offer (a stale cached selection).
   */
  private matchesContributedFilter(cipher: PopupCipherViewLike, selected?: string[]): boolean {
    const byOption = this.contributedFilterMatches();
    if (!selected?.length || byOption === undefined) {
      return true;
    }
    const id = String(cipher.id) as CipherId;
    return selected.some((optionId) => {
      const matches = byOption.get(optionId);
      return matches === undefined || matches.has(id);
    });
  }

  /**
   * The table's live chip/search selection, reshaped for `EmptyVaultComponent` — its `vault`/
   * `sharedFolder`/`type`/`folder` keys line up with the table's own `organization`/`collection`/
   * `cipherType`/`folder` filter values (see {@link filterPredicate}), so this is a rename, not a
   * behavioral remap. There's no `favorites` chip on this table, so that key is always unset.
   *
   * `search` is gated by {@link hasSearchText}, not read off the table's own raw `filterValues()`
   * directly: `bit-table-v2` adopts the projected `bit-search`'s value immediately on every
   * keystroke, while `hasSearchText` reflects the debounced, validated "is this actually searching"
   * fact `VaultPopupItemsService` uses to filter rows — reading the raw value would flash a
   * "no items match search term" state one keystroke ahead of the rows actually narrowing.
   */
  protected readonly emptyStateFilterValues = computed((): VaultItemsTableFilters => {
    const values = this.tableEl()?.filterValues() as
      | {
          cipherType?: CipherType | null;
          organization?: string[];
          collection?: string[];
          folder?: string[];
          search?: string;
          [contributedKey: string]: unknown;
        }
      | undefined;
    const contributed = values == null ? undefined : this.contributedSelection(values);

    return {
      search: this.hasSearchText() ? values?.search : undefined,
      type: values?.cipherType ?? undefined,
      vault: values?.organization,
      sharedFolder: values?.collection,
      folder: values?.folder,
      // No such key in the empty state's shape; carried so a selection alone reads as "filtered".
      ...(this.itemFilter != null && contributed?.length
        ? { [this.itemFilter.key]: contributed }
        : {}),
    };
  });

  /**
   * One row per unique cipher, for filter-chip counts. {@link rows} intentionally contains up to
   * three entries per cipher (autofill/favorites/allItems sections)
   */
  protected readonly uniqueRows = computed(() =>
    this.rows().filter((row) => row._section === "allItems"),
  );

  /**
   * Count of unique ciphers matching the current chip selection with `key` pinned to `value`.
   **/
  protected optionCount = (key: string, value: unknown): number => {
    const values = { ...(this.tableEl()?.filterValues() as any), [key]: value };
    return this.uniqueRows().filter((row) => this.filterPredicate(row, values)).length;
  };

  /**
   * The values a row holds for the chips counted in one pass. Each must agree with the chip's
   * matcher in {@link filterPredicate}.
   */
  private readonly optionValues = {
    collection: (row: VaultTableRow) => sharedFolderValues(row.cipher),
    folder: (row: VaultTableRow) => folderValues(row.cipher),
  };

  /**
   * {@link optionCount} for each entry of `pinned`, in one pass over the unique ciphers.
   */
  private optionCounts(key: "collection" | "folder", pinned: readonly unknown[]): number[] {
    const cleared = { ...(this.tableEl()?.filterValues() as any), [key]: null };
    return countOptions(
      this.uniqueRows(),
      (row) => this.filterPredicate(row, cleared),
      this.optionValues[key],
      pinned,
    );
  }

  /**
   * The filter options. Each stream empties when its filter doesn't apply (no orgs, or
   * folders/collections narrowed away by the selected organization), which hides that chip.
   *
   */
  protected readonly cipherTypeOptions = toSignal(this.listFiltersService.cipherTypes$, {
    initialValue: [] as ChipFilterOption<CipherType>[],
  });

  /**
   * Cached filter state to seed the table's chips on load.
   */
  protected readonly filtersToRestore = toSignal(
    this.listFiltersService.restoreFilters$().pipe(
      // Only the provided chip's cached selection is restored: any other has no control.
      map(({ contributed, ...rest }) => {
        const key = this.itemFilter?.key;
        const selected = key == null ? undefined : contributed?.[key];
        return key == null || selected == null ? rest : { ...rest, [key]: selected };
      }),
    ),
  );

  /** Whether the user left the toolbar's filter dialog open; restored when the popup reopens. */
  private readonly filterDialogOpen = this.listFiltersService.filterDialogOpen;

  /** The filter dialog is up while the user or the tour holds it open. */
  protected readonly showFilterDialog = computed(
    () => this.filterDialogOpen() || this.vaultTourService.filterDialogOpen(),
  );

  /** Closing the dialog releases the tour's hold too, which ends the tour on its step. */
  protected setFilterDialogOpen(open: boolean) {
    this.filterDialogOpen.set(open);
    if (!open) {
      this.vaultTourService.filterDialogOpen.set(false);
    }
  }

  protected readonly organizationOptions = toSignal(this.listFiltersService.organizations$, {
    initialValue: [] as ChipFilterOption<Organization>[],
  });

  /**
   * Organization names by id, including suspended organizations. {@link organizationOptions} omits
   * those unless the labeled filter row is on, so it can't always label their collections — see
   * {@link collectionsByOrg}.
   */
  private readonly organizationNames = toSignal(this.listFiltersService.organizationNames$, {
    initialValue: new Map<string, string>(),
  });

  private readonly collectionTree = toSignal(this.listFiltersService.collections$, {
    initialValue: [] as ChipFilterOption<CollectionView>[],
  });

  private readonly folderTree = toSignal(this.listFiltersService.folders$, {
    initialValue: [] as ChipFilterOption<FolderView>[],
  });

  /**
   * Narrowed to the scoped vault's collections — the vault chip is gone, so the filter service
   * hands back every organization's.
   */
  protected readonly collectionOptions = computed(() =>
    collectionOptionsInScope(this.collectionTree(), this.listTableService.vaultScope(), this.nav()),
  );
  /** Every active cipher, before the search narrows it — the folder chip's options come from here. */
  private readonly activeCiphers = toSignal(this.vaultPopupItemsService.activeCiphers$, {
    initialValue: [] as PopupCipherViewLike[],
  });

  /** The contributed chip's options, already localized by the host. Empty hides the chip. */
  protected readonly contributedFilterOptions = toSignal(
    this.itemFilter?.options$ ?? of<readonly VaultItemFilterOption[]>([]),
    { initialValue: [] as readonly VaultItemFilterOption[] },
  );

  /** Icon tile per cipher type, so each option's binding keeps a stable identity across checks. */
  protected readonly cipherTypeTiles = computed(() => {
    const tiles = new Map<CipherType, IconTileOptions>();
    for (const option of this.cipherTypeOptions()) {
      if (option.icon) {
        tiles.set(option.value as CipherType, { icon: option.icon });
      }
    }
    return tiles;
  });

  /** Icon tile per option, so each option's binding keeps a stable identity across checks. */
  protected readonly contributedFilterTiles = computed(() => {
    const tiles = new Map<string, IconTileOptions>();
    for (const option of this.contributedFilterOptions()) {
      tiles.set(option.id, { icon: option.icon, variant: option.tileVariant });
    }
    return tiles;
  });

  /**
   * Row IDs each option admits, read off the unsearched list so typing does not re-read. Read as
   * soon as the chip is offered, since every option shows a count. Until it lands every row passes
   * and counts are blank, and so after a failed read.
   */
  private readonly contributedFilterMatches = toSignal(
    toObservable(
      computed(() => ({
        options: this.contributedFilterOptions(),
        ciphers: this.activeCiphers(),
      })),
    ).pipe(
      switchMap(({ options, ciphers }) =>
        this.itemFilter == null || options.length === 0
          ? of<ReadonlyMap<string, ReadonlySet<CipherId>> | undefined>(undefined)
          : this.itemFilter
              .matches$(ciphers)
              .pipe(
                catchError(() =>
                  of<ReadonlyMap<string, ReadonlySet<CipherId>> | undefined>(undefined),
                ),
              ),
      ),
    ),
    { initialValue: undefined },
  );

  /** An option's count, blank until its matches have landed. */
  protected contributedFilterCount(optionId: string): number | undefined {
    return this.itemFilter == null || this.contributedFilterMatches() === undefined
      ? undefined
      : this.optionCount(this.itemFilter.key, [optionId]);
  }

  /**
   * Narrowed like {@link collectionOptions}, against the unsearched list: an option that vanished
   * as the user typed could not widen the results again.
   */
  protected readonly folderOptions = computed(() =>
    folderOptionsInScope(
      this.folderTree(),
      this.activeCiphers(),
      this.listTableService.vaultScope(),
    ),
  );

  /**
   * {@link folderOptions}, nested — pruned from {@link folderTree} rather than rebuilt from names,
   * since each node's name is already truncated to its own path segment. The "no folder" pseudo
   * option leads the tree as its own node, rather than projected content, since a chip can only
   * take its options as `options` or as projected content, never both; its `dividerBefore` marks
   * where the real folders start, standing in for a projected `bit-filter-option-divider`.
   */
  protected readonly nestedFolderOptions = computed<FilterOptionNode<string>[]>(() => {
    const visibleIds = new Set(
      this.folderOptions()
        .map((option) => option.value?.id)
        .filter((id): id is string => !!id),
    );
    const folders = this.toFilterOptionNodes(this.folderTree(), visibleIds, "folder");

    const noFolder = this.folderOptions().find((option) => !option.value?.id);
    if (!noFolder) {
      return folders;
    }
    const pinned: FilterOptionNode<string> = {
      value: NO_FOLDER,
      label: noFolder.label ?? "",
      iconTile: FOLDER_ICON_TILE,
      count: this.optionCounts("folder", [[NO_FOLDER]])[0],
    };
    if (folders.length === 0) {
      return [pinned];
    }
    return [pinned, { ...folders[0], dividerBefore: true }, ...folders.slice(1)];
  });

  /** True when collections span more than one organization — switches to org-sectioned layout. */
  protected readonly groupCollectionsByOrg = computed(() => {
    const orgIds = new Set(
      this.collectionOptions()
        .map((o) => o.value?.organizationId)
        .filter(Boolean),
    );
    return orgIds.size > 1;
  });

  /**
   * Collections grouped by owning org, each group sorted alphabetically (the service pre-sorts),
   * with groups themselves sorted by organization name. A collection whose organization isn't in
   * {@link organizationNames} falls back to the localized "organization" label.
   */
  protected readonly collectionsByOrg = computed(() => {
    const groups = new Map<
      string,
      { id: string; name: string; collections: ChipFilterOption<CollectionView>[] }
    >();
    for (const option of this.collectionOptions()) {
      const orgId = option.value?.organizationId as string | undefined;

      if (!orgId) {
        continue;
      }

      if (!groups.has(orgId)) {
        const orgName = this.organizationNames().get(orgId) ?? this.i18nService.t("organization");
        groups.set(orgId, { id: orgId, name: orgName, collections: [] });
      }
      groups.get(orgId)!.collections.push(option);
    }
    return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name));
  });

  /**
   * {@link collectionOptions}, nested — same approach as {@link nestedFolderOptions}. Used for
   * the ungrouped render; see {@link nestedCollectionsByOrg} for the grouped one.
   */
  protected readonly nestedCollectionOptions = computed(() => {
    const visibleIds = new Set<string>(
      this.collectionOptions()
        .map((o) => o.value?.id)
        .filter((id): id is NonNullable<typeof id> => id != null),
    );
    return this.toFilterOptionNodes(
      this.collectionTree(),
      visibleIds,
      "collection",
      this.collectionQualifier,
    );
  });

  /**
   * {@link collectionsByOrg}, nested per group the same way {@link nestedCollectionOptions} is,
   * for the grouped (multi-org) render. Pruning to each group's ids naturally excludes other
   * orgs' nodes too, since a collection only nests under its own org.
   */
  protected readonly nestedCollectionsByOrg = computed(() =>
    this.collectionsByOrg().map((group) => {
      const visibleIds = new Set<string>(
        group.collections
          .map((o) => o.value?.id)
          .filter((id): id is NonNullable<typeof id> => id != null),
      );
      return {
        ...group,
        collections: this.toFilterOptionNodes(
          this.collectionTree(),
          visibleIds,
          "collection",
          this.collectionQualifier,
        ),
      };
    }),
  );

  private readonly collectionQualifier = (collection: CollectionView) =>
    this.labeledFilterRow()
      ? this.organizationNames().get(collection.organizationId as string)
      : undefined;

  /**
   * Prunes a `ChipFilterOption` tree to nodes in `visibleIds`, keeping ancestors with a visible
   * descendant so nesting survives narrowing even when the ancestor itself didn't pass (e.g. a
   * folder with no directly-scoped items). Converts to {@link FilterOptionNode} for
   * `bit-filter-menu`'s `options` input — each node's `count` includes its full subtree so it
   * matches the item set that clicking the parent actually selects.
   */
  private toFilterOptionNodes<T extends { id: string }>(
    tree: ChipFilterOption<T>[],
    visibleIds: ReadonlySet<string>,
    key: "collection" | "folder",
    qualifierOf?: (value: T) => string | undefined,
  ): FilterOptionNode<string>[] {
    // Built first and counted after, so every node's count comes from one pass over the rows.
    const built: FilterOptionNode<string>[] = [];
    const prune = (options: ChipFilterOption<T>[]): FilterOptionNode<string>[] =>
      options.flatMap((option) => {
        const id = option.value?.id;
        if (id == null) {
          return [];
        }
        const children = prune(option.children ?? []);
        if (!visibleIds.has(id) && children.length === 0) {
          return [];
        }
        const node: FilterOptionNode<string> = {
          value: id,
          label: option.label ?? "",
          qualifier: option.value ? qualifierOf?.(option.value) : undefined,
          iconTile: key === "folder" ? FOLDER_ICON_TILE : COLLECTION_ICON_TILE,
          options: children,
        };
        built.push(node);
        return [node];
      });
    const nodes = prune(tree);
    const counts = this.optionCounts(
      key,
      built.map((node) => [node.value, ...subtreeValues(node.options ?? [])]),
    );
    built.forEach((node, index) => (node.count = counts[index]));
    return nodes;
  }

  protected readonly itemHeight = toSignal(
    this.compactModeService.enabled$.pipe(map((enabled) => (enabled ? 53 : 60))),
    { initialValue: 60 },
  );

  protected readonly currentUriIsBlocked = toSignal(
    this.vaultPopupAutofillService.currentTabIsOnBlocklist$,
  );

  /** Whether the popup is rendered in the sidebar, where the autofill refresh control is offered. */
  protected readonly showRefresh = BrowserPopupUtils.inSidebar(this.window);

  /** The all-items section heading, which becomes "Search results" while a search is active. */
  protected readonly allItemsSectionKey = computed(() =>
    this.hasSearchText() ? "searchResults" : "allItems",
  );

  /** The autofill section heading, which becomes "Suggested items" when the current URI is blocked. */
  protected readonly autofillSectionKey = computed(() =>
    this.currentUriIsBlocked() ? "itemSuggestions" : "autofillSuggestions",
  );

  /**
   * Whether the autofill section shows the "save a login for this site" tip in place of rows.
   * The tip keeps the section's header on screen, so `hideOnEmpty` has to be cleared alongside it.
   */
  protected readonly showEmptyAutofillTip = toSignal(this.listTableService.showEmptyAutofillTip$, {
    initialValue: false,
  });

  /** The autofill section's description text, set only while {@link showEmptyAutofillTip}. */
  protected readonly autofillDescription = computed(() =>
    this.showEmptyAutofillTip() ? this.i18nService.t("autofillSuggestionsTip") : undefined,
  );

  protected readonly favoritesOpenState = computed(
    () => this.vaultPopupSectionService.getOpenDisplayStateForSection("favorites")() ?? true,
  );

  protected readonly allItemsOpenState = computed(
    () => this.vaultPopupSectionService.getOpenDisplayStateForSection("allItems")() ?? true,
  );

  /** Persist a section's open/closed state when the user toggles its collapsible header. */
  protected setSectionCollapsed(section: "favorites" | "allItems", collapsed: boolean) {
    return this.vaultPopupSectionService.updateSectionOpenStoredState(section, !collapsed);
  }

  /**
   * Stable row identity for the table. The section prefix matters: the same cipher can appear in
   * both the autofill/favorites sections and all-items, so a bare `cipher.id` would collide.
   */
  protected readonly trackRow = (_: number, row: VaultTableRow) =>
    `${row._section}:${row.cipher.id}`;

  protected readonly isAutofill = (row: VaultTableRow) => row._section === "autofill";
  protected readonly isFavorites = (row: VaultTableRow) => row._section === "favorites";
  protected readonly isAllItems = (row: VaultTableRow) => row._section === "allItems";

  protected readonly isCard = (row: VaultTableRow) =>
    CipherViewLikeUtils.getType(row.cipher) === CipherType.Card;
  protected readonly isIdentity = (row: VaultTableRow) =>
    CipherViewLikeUtils.getType(row.cipher) === CipherType.Identity;

  constructor() {
    // Keep the input in sync with the vault in view's applied search text (e.g. restored state).
    // Read as a signal: the shared observable replays the previous vault's text to a page rebuilt by
    // a vault switch, before it catches up.
    effect(() => {
      this.searchText = this.listTableService.searchText();
    });

    // Debounced apply lives in the service; the component just feeds it and owns the subscription.
    this.listTableService
      .applyFilterOnInput(this.searchText$)
      .pipe(takeUntilDestroyed())
      .subscribe();

    // Announce when all selected organizations become deactivated.
    toObservable(this.showDeactivatedOrg)
      .pipe(takeUntilDestroyed(), distinctUntilChanged(), skip(1), filter(Boolean))
      .subscribe(() => {
        void this.liveAnnouncer.announce(
          `${this.i18nService.t("organizationIsDeactivated")} ${this.i18nService.t("contactYourOrgAdmin")}`,
          "polite",
        );
      });

    // Wire up persistence after the first render so we can access the table reference.
    afterNextRender(() => {
      const table = this.tableEl();
      if (!table) {
        return;
      }

      // Persist cache and update service state whenever chip selections change. Held until the
      // cache has resolved: the table reports its empty selection on mount, and saving that first
      // would overwrite the vault's entry before it was read back.
      toObservable(table.filterValues, { injector: this.injector })
        .pipe(
          skip(1),
          filter(() => this.filtersToRestore() !== undefined),
          takeUntilDestroyed(this.destroyRef),
        )
        .subscribe((values: any) => {
          const contributed = this.contributedSelection(values);
          this.listFiltersService.saveFilters({
            ...values,
            contributed:
              this.itemFilter == null || contributed == null
                ? {}
                : { [this.itemFilter.key]: contributed },
          });
        });
    });
  }

  onSearchTextChanged() {
    this.searchText$.next(this.searchText);
  }

  /** Clears the search box, leaving chip filters untouched — the empty slot's "Clear search". */
  clearSearch() {
    this.searchText = "";
    this.onSearchTextChanged();
  }

  /** Clears every chip filters — the empty slot's "Clear all". */
  clearFilters() {
    for (const control of this.tableEl()?.filterControls() ?? []) {
      if (control.key() !== "search") {
        control.setValue(undefined);
      }
    }
  }

  async navigateToImport(): Promise<void> {
    if (await this.configService.getFeatureFlag(FeatureFlag.ImportUpgrade)) {
      await this.importUpgradeNavigationService.openImportSourceSelectTab();
      return;
    }

    await this.router.navigate(["/import"]);
  }

  /**
   * Primary click action for a row: autofill for autofill-section rows, otherwise navigate to view.
   */
  onCipherSelect(row: VaultTableRow) {
    return row.actions.primaryAutofill
      ? this.listTableService.doAutofill(row.cipher)
      : this.listTableService.viewCipher(row.cipher);
  }

  launchCipher(cipher: CipherViewLike) {
    return this.listTableService.launchCipher(cipher);
  }

  doAutofill(cipher: PopupCipherViewLike) {
    return this.listTableService.doAutofill(cipher);
  }

  /** Refreshes the current tab so the autofill suggestions repopulate. */
  refreshCurrentTab() {
    return this.listTableService.refreshCurrentTab();
  }

  orgIconTooltip({ collectionIds, collections }: PopupCipherViewLike) {
    if (collectionIds.length > 1 || !collections) {
      return this.i18nService.t("nSharedFolders", collectionIds.length);
    }
    return collections[0]?.name;
  }
}
