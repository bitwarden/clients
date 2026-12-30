import { computed, DestroyRef, inject, Injectable, signal } from "@angular/core";
import { takeUntilDestroyed, toSignal } from "@angular/core/rxjs-interop";
import { FormBuilder } from "@angular/forms";
import {
  combineLatest,
  concatMap,
  distinctUntilChanged,
  filter,
  map,
  merge,
  of,
  Subject,
  switchMap,
  tap,
} from "rxjs";

// This import has been flagged as unallowed for this class. It may be involved in a circular dependency loop.
// eslint-disable-next-line no-restricted-imports
import { CollectionService } from "@bitwarden/admin-console/common";
import {
  filterOrganizationsByOwnershipPolicy,
  isConfirmedEnabledMemberOrg,
  OrganizationService,
} from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { PolicyType } from "@bitwarden/common/admin-console/enums";
import {
  Collection,
  CollectionTypes,
  CollectionView,
} from "@bitwarden/common/admin-console/models/collections";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { Policy } from "@bitwarden/common/admin-console/models/domain/policy";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AvatarService } from "@bitwarden/common/auth/abstractions/avatar.service";
import { getOptionalUserId } from "@bitwarden/common/auth/services/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { SyncService } from "@bitwarden/common/platform/sync";
import { CollectionId, OrganizationId, UserId } from "@bitwarden/common/types/guid";
import { VaultSettingsService } from "@bitwarden/common/vault/abstractions/vault-settings/vault-settings.service";
import { getAvatarDefaultColor, IconTileOptions, Option } from "@bitwarden/components";

import { orgIconTile, personalIconTile } from "../../models/vault-icon-tile";
import { sharedFolderDisplayName } from "../../utils/shared-folder-name";

/**
 * Shared component-scoped reactive state for selecting a client-local default item owner
 * and collection. Provide at the host component level so subscriptions follow its lifecycle.
 */
@Injectable()
export class DefaultItemOwnerSettingsState {
  private readonly accountService = inject(AccountService);
  private readonly avatarService = inject(AvatarService);
  private readonly collectionService = inject(CollectionService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly formBuilder = inject(FormBuilder);
  private readonly i18nService = inject(I18nService);
  private readonly logService = inject(LogService, { optional: true });
  private readonly organizationService = inject(OrganizationService);
  private readonly policyService = inject(PolicyService);
  private readonly syncService = inject(SyncService);
  private readonly vaultSettingsService = inject(VaultSettingsService);

  /** Reactive form holding the selected default organization and collection ids. */
  readonly form = this.formBuilder.group({
    organizationId: [null as OrganizationId | null],
    collectionId: [null as CollectionId | null],
  });

  private readonly activeUserId$ = this.accountService.activeAccount$.pipe(
    getOptionalUserId,
    distinctUntilChanged(),
  );

  private readonly allOrganizations$ = this.activeUserId$.pipe(
    switchMap((userId) =>
      userId
        ? this.organizationService
            .organizations$(userId)
            .pipe(
              map((orgs) =>
                orgs
                  .filter(isConfirmedEnabledMemberOrg)
                  .sort(Utils.getSortFunction(this.i18nService, "name")),
              ),
            )
        : of<Organization[]>([]),
    ),
  );

  private readonly allCollections$ = this.activeUserId$.pipe(
    switchMap((userId) =>
      userId ? this.collectionService.decryptedCollections$(userId) : of<CollectionView[]>([]),
    ),
  );

  private readonly orgDataOwnershipPolicies$ = this.activeUserId$.pipe(
    switchMap((userId) =>
      userId
        ? this.policyService.policiesByType$(PolicyType.OrganizationDataOwnership, userId)
        : of<Policy[]>([]),
    ),
  );

  private readonly ownerPolicyState$ = combineLatest([
    this.allOrganizations$,
    this.orgDataOwnershipPolicies$,
  ]).pipe(
    map(([allOrgs, policies]) => ({
      allOrgs,
      selectableOrgs: filterOrganizationsByOwnershipPolicy(allOrgs, policies),
      allowPersonal: policies.length === 0,
    })),
  );

  private readonly ownerPolicyState = toSignal(this.ownerPolicyState$, {
    initialValue: {
      allOrgs: [] as Organization[],
      selectableOrgs: [] as Organization[],
      allowPersonal: true,
    },
  });

  private readonly allCollections = toSignal(this.allCollections$, {
    initialValue: [] as CollectionView[],
  });

  /** Policy-filtered confirmed, enabled member organizations selectable as default owner. */
  readonly organizations = computed(() => this.ownerPolicyState().selectableOrgs);

  /** Whether personal vault ownership is permitted under current policies. */
  readonly allowPersonalOwnership = computed(() => this.ownerPolicyState().allowPersonal);

  /** Currently selected organization id, or `null` when personal vault is selected. */
  readonly selectedOrganizationId = signal<OrganizationId | null>(null);

  /** Memoized organization icon tiles keyed by org id so `bit-select` receives stable references. */
  readonly orgIconTiles = computed(() => {
    const tiles = new Map<string, IconTileOptions>();
    for (const org of this.organizations()) {
      tiles.set(org.id, orgIconTile(org.productTierType));
    }
    return tiles;
  });

  /** Memoized personal vault icon tile tinted to the active user's avatar color. */
  readonly personalVaultTile = toSignal(
    this.accountService.activeAccount$.pipe(
      switchMap((account) =>
        account
          ? this.avatarService
              .getUserAvatarColor$(account.id)
              .pipe(map((color) => personalIconTile(color ?? getAvatarDefaultColor(account.id))))
          : of(personalIconTile("brand")),
      ),
    ),
    { initialValue: personalIconTile("brand") },
  );

  /** Writable, assigned collections belonging to the currently selected organization. */
  readonly collectionOptions = computed(() => {
    const orgId = this.selectedOrganizationId();
    if (!orgId) {
      return [];
    }
    return this.allCollections()
      .filter((c) => c.organizationId === orgId && c.assigned && !c.readOnly)
      .sort((a, b) => {
        const aDefault = a.type === CollectionTypes.DefaultUserCollection ? -1 : 0;
        const bDefault = b.type === CollectionTypes.DefaultUserCollection ? -1 : 0;
        if (aDefault !== bDefault) {
          return aDefault - bDefault;
        }
        return this.i18nService.collator.compare(
          sharedFolderDisplayName(a, this.i18nService),
          sharedFolderDisplayName(b, this.i18nService),
        );
      })
      .map((c) => ({
        id: c.id as CollectionId,
        name: sharedFolderDisplayName(c, this.i18nService),
      }));
  });

  /** Select options for the default owner dropdown, including personal vault when allowed. */
  readonly ownerSelectItems = computed<Option<OrganizationId>[]>(() => {
    const options: Option<OrganizationId>[] = [];
    if (this.allowPersonalOwnership()) {
      options.push({
        value: null,
        label: this.i18nService.t("myVault"),
        iconTile: this.personalVaultTile(),
      });
    }
    for (const org of this.organizations()) {
      options.push({
        value: org.id,
        label: org.name,
        iconTile: this.orgIconTiles().get(org.id),
      });
    }
    return options;
  });

  /** Select options for the default collection dropdown, prefixed with the empty option. */
  readonly collectionSelectItems = computed<Option<CollectionId>[]>(() => [
    { value: null, label: this.i18nService.t("noDefaultCollection") },
    ...this.collectionOptions().map((collection) => ({
      value: collection.id,
      label: collection.name,
    })),
  ]);

  /** Starts syncing form state with stored defaults, policies, collections, and user edits. */
  init(): void {
    type SnapshotTuple = readonly [
      UserId,
      OrganizationId | null,
      CollectionId | null,
      {
        allOrgs: Organization[];
        selectableOrgs: Organization[];
        allowPersonal: boolean;
      },
      CollectionView[],
      Collection[] | null,
      Date | null,
    ];

    type UserEditEvent =
      | { kind: "org"; organizationId: OrganizationId | null; userId: UserId | null }
      | {
          kind: "collection";
          collectionId: CollectionId | null;
          capturedOrgId: OrganizationId | null;
          userId: UserId | null;
        };

    let latestActiveUserId: UserId | null = null;
    let activeSnapshotUserId: UserId | null = null;
    let lastPersistedOrgId: OrganizationId | null = null;
    let lastPersistedOrgUserId: UserId | null = null;
    let pendingUserEdits = 0;
    let deferredSnapshot: SnapshotTuple | null = null;
    const replaySnapshot$ = new Subject<SnapshotTuple>();

    const liveSnapshots$ = this.activeUserId$.pipe(
      tap((userId) => {
        if (latestActiveUserId !== userId) {
          latestActiveUserId = userId;
          deferredSnapshot = null;
        }
      }),
      switchMap((userId) => {
        if (!userId) {
          return of(null);
        }
        return combineLatest([
          of(userId),
          this.vaultSettingsService.defaultItemOrganizationId$,
          this.vaultSettingsService.defaultItemCollectionId$,
          this.ownerPolicyState$,
          this.allCollections$,
          this.collectionService.encryptedCollections$(userId),
          this.syncService.lastSync$(userId),
        ]);
      }),
    );

    merge(liveSnapshots$, replaySnapshot$)
      .pipe(
        concatMap(async (snapshot) => {
          try {
            if (!snapshot) {
              activeSnapshotUserId = null;
              lastPersistedOrgId = null;
              lastPersistedOrgUserId = null;
              deferredSnapshot = null;
              this.selectedOrganizationId.set(null);
              this.form.setValue(
                { organizationId: null, collectionId: null },
                { emitEvent: false },
              );
              return;
            }

            const [
              userId,
              savedOrgId,
              savedCollectionId,
              policyState,
              collections,
              encryptedCollections,
              lastSync,
            ] = snapshot;
            if (userId === activeSnapshotUserId && pendingUserEdits > 0) {
              deferredSnapshot = snapshot;
              return;
            }
            if (userId !== activeSnapshotUserId) {
              deferredSnapshot = null;
            }
            activeSnapshotUserId = userId;
            lastPersistedOrgId = savedOrgId;
            lastPersistedOrgUserId = userId;

            const { allOrgs, selectableOrgs, allowPersonal } = policyState;

            const savedOrgExists = savedOrgId != null && allOrgs.some((o) => o.id === savedOrgId);
            const savedOrgSelectable =
              savedOrgId != null && selectableOrgs.some((o) => o.id === savedOrgId);
            let validOrgId: OrganizationId | null = null;
            if (savedOrgSelectable) {
              validOrgId = savedOrgId;
            } else if (!allowPersonal && selectableOrgs.length > 0) {
              validOrgId = selectableOrgs[0].id;
            }

            const savedCollectionValid =
              validOrgId != null &&
              savedCollectionId != null &&
              collections.some(
                (c) =>
                  c.id === savedCollectionId &&
                  c.organizationId === validOrgId &&
                  c.assigned &&
                  !c.readOnly,
              );
            const validCollectionId = savedCollectionValid ? savedCollectionId : null;

            this.selectedOrganizationId.set(validOrgId);
            this.form.setValue(
              {
                organizationId: validOrgId,
                collectionId: validCollectionId,
              },
              { emitEvent: false },
            );

            const collectionsDecrypted =
              encryptedCollections != null && collections.length === encryptedCollections.length;

            // Gate automatic storage cleanup on a completed sync (and complete collection decryption
            // for collection cleanup) so cold starts or transient decryption failures never wipe valid
            // defaults. Leave a confirmed non-policy org untouched when filtered by policy.
            if (lastSync != null) {
              if (savedOrgId != null && !savedOrgExists) {
                await this.vaultSettingsService.setDefaultItemOrganizationId(null, userId);
                if (
                  activeSnapshotUserId === userId &&
                  lastPersistedOrgUserId === userId &&
                  lastPersistedOrgId === savedOrgId
                ) {
                  lastPersistedOrgId = null;
                }
              } else if (
                collectionsDecrypted &&
                savedOrgId === validOrgId &&
                savedCollectionId != null &&
                !savedCollectionValid
              ) {
                await this.vaultSettingsService.setDefaultItemCollectionId(null, userId);
              }
            }
          } catch (error: unknown) {
            this.logService?.error("Failed to sync or clean up default item owner setting", error);
          }
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();

    const organizationChanges$ = this.form.controls.organizationId.valueChanges.pipe(
      map((organizationId): UserEditEvent => ({
        kind: "org",
        organizationId,
        userId: activeSnapshotUserId,
      })),
    );
    const collectionChanges$ = this.form.controls.collectionId.valueChanges.pipe(
      map((collectionId): UserEditEvent => ({
        kind: "collection",
        collectionId,
        capturedOrgId: this.form.controls.organizationId.value,
        userId: activeSnapshotUserId,
      })),
    );

    merge(organizationChanges$, collectionChanges$)
      .pipe(
        filter((event): event is UserEditEvent & { userId: UserId } => event.userId != null),
        tap(() => {
          pendingUserEdits++;
        }),
        concatMap(async (event) => {
          try {
            if (event.kind === "org") {
              if (event.userId === activeSnapshotUserId) {
                this.selectedOrganizationId.set(event.organizationId);
                this.form.controls.collectionId.setValue(null, { emitEvent: false });
              }
              await this.vaultSettingsService.setDefaultItemOrganizationId(
                event.organizationId,
                event.userId,
              );
              if (event.userId === activeSnapshotUserId) {
                lastPersistedOrgId = event.organizationId;
                lastPersistedOrgUserId = event.userId;
              }
              return;
            }

            const { collectionId, capturedOrgId, userId } = event;
            if (collectionId != null && capturedOrgId != null) {
              // Yield one microtask so a synchronous org change in the same turn supersedes this
              // collection edit before writing the auto-selected org (without awaiting
              // `defaultItemOrganizationId$`, which hangs when logged out).
              await Promise.resolve();
            }
            if (
              userId !== activeSnapshotUserId ||
              this.form.controls.organizationId.value !== capturedOrgId
            ) {
              return;
            }
            if (collectionId != null && capturedOrgId != null) {
              const needsOrgWrite =
                lastPersistedOrgUserId !== userId || lastPersistedOrgId !== capturedOrgId;
              if (needsOrgWrite) {
                await this.vaultSettingsService.setDefaultItemOrganizationId(capturedOrgId, userId);
                if (userId === activeSnapshotUserId) {
                  lastPersistedOrgId = capturedOrgId;
                  lastPersistedOrgUserId = userId;
                }
                if (
                  userId !== activeSnapshotUserId ||
                  this.form.controls.organizationId.value !== capturedOrgId
                ) {
                  return;
                }
              }
            }
            await this.vaultSettingsService.setDefaultItemCollectionId(collectionId, userId);
          } catch (error: unknown) {
            this.logService?.error("Failed to save default item owner setting", error);
          } finally {
            pendingUserEdits--;
            if (pendingUserEdits === 0 && deferredSnapshot != null) {
              const snapshotToReplay = deferredSnapshot;
              deferredSnapshot = null;
              if (
                snapshotToReplay[0] === activeSnapshotUserId &&
                snapshotToReplay[0] === latestActiveUserId
              ) {
                replaySnapshot$.next(snapshotToReplay);
              }
            }
          }
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();
  }
}
