import { Injectable, Signal, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { Observable, combineLatest, distinctUntilChanged, map, shareReplay } from "rxjs";

// eslint-disable-next-line no-restricted-imports
import { CollectionService } from "@bitwarden/admin-console/common";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import {
  StateProvider,
  UserKeyDefinition,
  VAULT_NAV_TREE_DISK,
} from "@bitwarden/common/platform/state";
import { OrganizationId, UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { FolderService } from "@bitwarden/common/vault/abstractions/folder/folder.service.abstraction";
import { filterOutNullish } from "@bitwarden/common/vault/utils/observable-utilities";

import { PinnedSharedFoldersService } from "./pinned-shared-folders.service";
import {
  VaultNavTreeNode,
  buildFolderNodes,
  buildSharedFolderNodes,
  countCollectionsByOrganization,
  countFolders,
} from "./vault-nav-tree-nodes";

/**
 * The tree nodes the user expanded in the side nav. Kept per device and outliving lock and
 * logout.
 */
export const NAV_TREE_EXPANDED_IDS_KEY = UserKeyDefinition.array<string>(
  VAULT_NAV_TREE_DISK,
  "navTreeExpandedIds",
  {
    deserializer: (id) => id,
    clearOn: [],
  },
);

const MAX_EXPANDED_IDS = 500;

const sameCounts = <V>(
  a: ReadonlyMap<string, V>,
  b: ReadonlyMap<string, V>,
  sameValue: (x: V, y: V) => boolean,
): boolean => {
  if (a.size !== b.size) {
    return false;
  }
  for (const [key, value] of a) {
    const other = b.get(key);
    if (other === undefined || !sameValue(value, other)) {
      return false;
    }
  }
  return true;
};

/** Builds the side nav's folder trees, with item counts, and owns which nodes are expanded. */
@Injectable({ providedIn: "root" })
export class VaultNavTreeService {
  private readonly cipherService = inject(CipherService);
  private readonly folderService = inject(FolderService);
  private readonly collectionService = inject(CollectionService);
  private readonly i18nService = inject(I18nService);
  private readonly configService = inject(ConfigService);
  private readonly pinnedSharedFolders = inject(PinnedSharedFoldersService);
  private readonly stateProvider = inject(StateProvider);
  private readonly collectionIdsByOrganization = new Map<
    UserId,
    Observable<Map<string, Map<string, Set<string>>>>
  >();

  /** Whether the tree replaces the flat and pinned nav. False until the config loads. */
  readonly enabled: Signal<boolean> = toSignal(
    this.configService.getFeatureFlag$(FeatureFlag.PM49761_VaultNavTree),
    { initialValue: false },
  );

  /**
   * The user's folders nested by "/", then a trailing "No folder" node. Counts span the whole
   * vault, so organization items filed in a folder count. An account with no folders emits `[]`.
   */
  folderTree$(userId: UserId): Observable<VaultNavTreeNode[]> {
    const counts$ = this.cipherService.cipherListViews$(userId).pipe(
      filterOutNullish(),
      map((ciphers) => countFolders(ciphers)),
      // The list views change on any edit; the tree only rebuilds when a count does.
      distinctUntilChanged((a, b) => sameCounts(a, b, (x, y) => x === y)),
    );

    return combineLatest([this.folderService.folderViews$(userId), counts$]).pipe(
      map(([folders, counts]) =>
        buildFolderNodes({ folders, counts, i18nService: this.i18nService }),
      ),
    );
  }

  /**
   * One organization's shared folders nested by "/", without the user's default "My items"
   * collection, led by a "Pinned" group when any of its folders are pinned. Emits `[]` when the
   * user can see none.
   */
  sharedFolderTree$(
    userId: UserId,
    organizationId: OrganizationId,
  ): Observable<VaultNavTreeNode[]> {
    const idsByCollection$ = this.collectionIds$(userId).pipe(
      map((byOrganization) => byOrganization.get(organizationId) ?? new Map<string, Set<string>>()),
      // The list views change on any edit; the tree only rebuilds when a collection's items do.
      distinctUntilChanged((a, b) =>
        sameCounts(a, b, (x, y) => x.size === y.size && [...x].every((id) => y.has(id))),
      ),
    );

    return combineLatest([
      this.collectionService.decryptedCollections$(userId),
      idsByCollection$,
      this.pinnedSharedFolders.pinnedIds$(userId),
    ]).pipe(
      map(([collections, idsByCollection, pinnedIds]) =>
        buildSharedFolderNodes({
          organizationId,
          collections,
          idsByCollection,
          pinnedIds,
          i18nService: this.i18nService,
        }),
      ),
    );
  }

  /** One scan of the items per emission, shared by every organization's tree. */
  private collectionIds$(userId: UserId): Observable<Map<string, Map<string, Set<string>>>> {
    let shared$ = this.collectionIdsByOrganization.get(userId);
    if (shared$ === undefined) {
      shared$ = this.cipherService.cipherListViews$(userId).pipe(
        filterOutNullish(),
        map((ciphers) => countCollectionsByOrganization(ciphers)),
        shareReplay({ bufferSize: 1, refCount: true }),
      );
      this.collectionIdsByOrganization.set(userId, shared$);
    }
    return shared$;
  }

  /** The expanded node ids on this device. Empty means everything is collapsed. */
  expandedIds$(userId: UserId): Observable<string[]> {
    return this.stateProvider
      .getUser(userId, NAV_TREE_EXPANDED_IDS_KEY)
      .state$.pipe(map((ids) => ids ?? []));
  }

  /**
   * Stores the expanded ids, without duplicates and capped to the latest 500. Ids that no longer
   * resolve to a node are kept, so a folder that is briefly unavailable comes back expanded.
   */
  async setExpandedIds(userId: UserId, ids: readonly string[]): Promise<void> {
    const unique = [...new Set(ids)].slice(-MAX_EXPANDED_IDS);
    await this.stateProvider.getUser(userId, NAV_TREE_EXPANDED_IDS_KEY).update(() => unique);
  }
}
