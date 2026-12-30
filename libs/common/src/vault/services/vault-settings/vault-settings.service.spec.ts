import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, firstValueFrom, map, NEVER, of, switchMap } from "rxjs";

import { FakeAccountService, mockAccountServiceWith } from "../../../../spec/fake-account-service";
import { FakeStateProvider } from "../../../../spec/fake-state-provider";
import { Utils } from "../../../platform/misc/utils";
import { StateProvider, UserKeyDefinition } from "../../../platform/state";
import { CollectionId, OrganizationId, UserId } from "../../../types/guid";
import {
  DEFAULT_ITEM_COLLECTION_ID,
  DEFAULT_ITEM_ORGANIZATION_ID,
} from "../key-state/vault-settings.state";
import { RestrictedItemTypesService } from "../restricted-item-types.service";

import { VaultSettingsService } from "./vault-settings.service";

describe("VaultSettingsService", () => {
  let service: VaultSettingsService;
  let accountService: FakeAccountService;
  let stateProvider: FakeStateProvider;
  let restrictedItemTypesService: MockProxy<RestrictedItemTypesService>;

  const mockUserId = Utils.newGuid() as UserId;

  beforeEach(() => {
    accountService = mockAccountServiceWith(mockUserId);
    stateProvider = new FakeStateProvider(accountService);

    restrictedItemTypesService = mock<RestrictedItemTypesService>();
    Object.assign(restrictedItemTypesService, { restricted$: of([]) });

    service = new VaultSettingsService(stateProvider, restrictedItemTypesService);
  });

  describe("showAtRiskPasswordNotifications$", () => {
    it("defaults to true when no value is stored", async () => {
      const result = await firstValueFrom(service.showAtRiskPasswordNotifications$);
      expect(result).toBe(true);
    });

    it("emits false after setShowAtRiskPasswordNotifications(false)", async () => {
      await service.setShowAtRiskPasswordNotifications(false);
      const result = await firstValueFrom(service.showAtRiskPasswordNotifications$);
      expect(result).toBe(false);
    });

    it("emits true after setShowAtRiskPasswordNotifications(true)", async () => {
      await service.setShowAtRiskPasswordNotifications(false);
      await service.setShowAtRiskPasswordNotifications(true);
      const result = await firstValueFrom(service.showAtRiskPasswordNotifications$);
      expect(result).toBe(true);
    });
  });

  describe("defaultItemOrganizationId$ and defaultItemCollectionId$", () => {
    const orgId1 = Utils.newGuid() as OrganizationId;
    const orgId2 = Utils.newGuid() as OrganizationId;
    const collectionId1 = Utils.newGuid() as CollectionId;
    const collectionId2 = Utils.newGuid() as CollectionId;

    it("defaults both to null when no value is stored", async () => {
      expect(await firstValueFrom(service.defaultItemOrganizationId$)).toBeNull();
      expect(await firstValueFrom(service.defaultItemCollectionId$)).toBeNull();
    });

    it("stores and emits default organization and collection IDs", async () => {
      await service.setDefaultItemOrganizationId(orgId1);
      await service.setDefaultItemCollectionId(collectionId1);

      expect(await firstValueFrom(service.defaultItemOrganizationId$)).toBe(orgId1);
      expect(await firstValueFrom(service.defaultItemCollectionId$)).toBe(collectionId1);
    });

    it("clears default collection before updating default organization", async () => {
      await service.setDefaultItemOrganizationId(orgId1);
      await service.setDefaultItemCollectionId(collectionId1);

      const events: string[] = [];
      const orgSub = service.defaultItemOrganizationId$.subscribe((orgId) =>
        events.push(`org:${orgId}`),
      );
      const colSub = service.defaultItemCollectionId$.subscribe((colId) =>
        events.push(`col:${colId}`),
      );
      events.length = 0;

      await service.setDefaultItemOrganizationId(orgId2);
      orgSub.unsubscribe();
      colSub.unsubscribe();

      expect(events).toEqual(["col:null", `org:${orgId2}`]);
      expect(await firstValueFrom(service.defaultItemOrganizationId$)).toBe(orgId2);
      expect(await firstValueFrom(service.defaultItemCollectionId$)).toBeNull();
    });

    it("clears default collection before resetting default organization to null", async () => {
      await service.setDefaultItemOrganizationId(orgId1);
      await service.setDefaultItemCollectionId(collectionId1);

      const events: string[] = [];
      const orgSub = service.defaultItemOrganizationId$.subscribe((orgId) =>
        events.push(`org:${orgId}`),
      );
      const colSub = service.defaultItemCollectionId$.subscribe((colId) =>
        events.push(`col:${colId}`),
      );
      events.length = 0;

      await service.setDefaultItemOrganizationId(null);
      orgSub.unsubscribe();
      colSub.unsubscribe();

      expect(events).toEqual(["col:null", "org:null"]);
      expect(await firstValueFrom(service.defaultItemOrganizationId$)).toBeNull();
      expect(await firstValueFrom(service.defaultItemCollectionId$)).toBeNull();
    });

    it("preserves default collection when setting the same organization ID", async () => {
      await service.setDefaultItemOrganizationId(orgId1);
      await service.setDefaultItemCollectionId(collectionId1);

      await service.setDefaultItemOrganizationId(orgId1);

      expect(await firstValueFrom(service.defaultItemOrganizationId$)).toBe(orgId1);
      expect(await firstValueFrom(service.defaultItemCollectionId$)).toBe(collectionId1);
    });

    it("refuses to persist a non-null collection ID when default organization is null", async () => {
      await service.setDefaultItemCollectionId(collectionId1);

      expect(await firstValueFrom(service.defaultItemOrganizationId$)).toBeNull();
      expect(await firstValueFrom(service.defaultItemCollectionId$)).toBeNull();
    });

    it("serializes concurrent organization reset and collection write without leaving an orphaned collection", async () => {
      await service.setDefaultItemOrganizationId(orgId1);
      await service.setDefaultItemCollectionId(collectionId1);

      await Promise.all([
        service.setDefaultItemOrganizationId(null),
        service.setDefaultItemCollectionId(collectionId2),
      ]);

      expect(await firstValueFrom(service.defaultItemOrganizationId$)).toBeNull();
      expect(await firstValueFrom(service.defaultItemCollectionId$)).toBeNull();
    });

    it("isolates defaults per account when switching active account", async () => {
      const otherUserId = Utils.newGuid() as UserId;
      await accountService.addAccount(otherUserId, {
        email: "other@example.com",
        emailVerified: true,
        name: "Other User",
      });

      // FakeActiveUserState is not partitioned by activeUserId, so route getActive() through
      // FakeSingleUserStateProvider keyed by accountService.activeAccount$ for this test.
      const backingProvider = new FakeStateProvider(accountService);
      const partitionedStateProvider = Object.assign(
        mock<StateProvider>({
          getGlobal: (key) => backingProvider.getGlobal(key),
          getUser: (userId, key) => backingProvider.getUser(userId, key),
          getActive: <T>(key: UserKeyDefinition<T>) => {
            const combinedState$ = accountService.activeAccount$.pipe(
              switchMap((account) =>
                account
                  ? backingProvider
                      .getUser(account.id, key)
                      .state$.pipe(map((state) => [account.id, state] as [UserId, T | null]))
                  : of([null as unknown as UserId, null as T | null] as [UserId, T | null]),
              ),
            );
            return {
              state$: combinedState$.pipe(map(([, state]) => state)),
              combinedState$,
              update: async (configureState) => {
                const userId = accountService.activeUserId;
                const updated = await backingProvider.getUser(userId, key).update(configureState);
                return [userId, updated];
              },
            };
          },
        }),
        { activeUserId$: accountService.activeAccount$.pipe(map((account) => account?.id)) },
      );
      const switchedService = new VaultSettingsService(
        partitionedStateProvider,
        restrictedItemTypesService,
      );

      const observedOrgs: (OrganizationId | null)[] = [];
      const observedCollections: (CollectionId | null)[] = [];
      const orgSub = switchedService.defaultItemOrganizationId$.subscribe((v) =>
        observedOrgs.push(v),
      );
      const colSub = switchedService.defaultItemCollectionId$.subscribe((v) =>
        observedCollections.push(v),
      );

      await switchedService.setDefaultItemOrganizationId(orgId1);
      await switchedService.setDefaultItemCollectionId(collectionId1);

      await accountService.switchAccount(otherUserId);
      expect(await firstValueFrom(switchedService.defaultItemOrganizationId$)).toBeNull();
      expect(await firstValueFrom(switchedService.defaultItemCollectionId$)).toBeNull();

      await switchedService.setDefaultItemOrganizationId(orgId2);
      await switchedService.setDefaultItemCollectionId(collectionId2);

      await accountService.switchAccount(mockUserId);
      orgSub.unsubscribe();
      colSub.unsubscribe();

      expect(await firstValueFrom(switchedService.defaultItemOrganizationId$)).toBe(orgId1);
      expect(await firstValueFrom(switchedService.defaultItemCollectionId$)).toBe(collectionId1);
      expect(observedOrgs).toContain(orgId2);
      expect(observedCollections).toContain(collectionId2);
    });

    it("clears default owner and collection on logout while preserving them across lock", () => {
      expect(DEFAULT_ITEM_ORGANIZATION_ID.clearOn).toEqual(["logout"]);
      expect(DEFAULT_ITEM_COLLECTION_ID.clearOn).toEqual(["logout"]);
    });

    it("no-ops without hanging when logged out and processes subsequent writes after login", async () => {
      const activeUserId$ = new BehaviorSubject<UserId | undefined>(undefined);
      const backingProvider = new FakeStateProvider(accountService);
      const logoutAwareProvider = Object.assign(
        mock<StateProvider>({
          getGlobal: (key) => backingProvider.getGlobal(key),
          getUser: (userId, key) => backingProvider.getUser(userId, key),
          getActive: () => ({
            state$: NEVER,
            combinedState$: NEVER,
            update: () => {
              throw new Error("getActive.update should not be called by default item owner setters");
            },
          }),
        }),
        { activeUserId$ },
      );
      const logoutService = new VaultSettingsService(
        logoutAwareProvider,
        restrictedItemTypesService,
      );

      await logoutService.setDefaultItemOrganizationId(orgId1);
      await logoutService.setDefaultItemCollectionId(collectionId1);

      activeUserId$.next(mockUserId);
      await logoutService.setDefaultItemOrganizationId(orgId2);
      await logoutService.setDefaultItemCollectionId(collectionId2);

      expect(
        await firstValueFrom(backingProvider.getUser(mockUserId, DEFAULT_ITEM_ORGANIZATION_ID).state$),
      ).toBe(orgId2);
      expect(
        await firstValueFrom(backingProvider.getUser(mockUserId, DEFAULT_ITEM_COLLECTION_ID).state$),
      ).toBe(collectionId2);
    });

    it("does not clobber another account when activeUserId$ switches mid-write", async () => {
      const userB = Utils.newGuid() as UserId;
      await accountService.addAccount(userB, {
        email: "userb@example.com",
        emailVerified: true,
        name: "User B",
      });
      const activeUserId$ = new BehaviorSubject<UserId | undefined>(mockUserId);
      const backingProvider = new FakeStateProvider(accountService);

      await backingProvider.getUser(mockUserId, DEFAULT_ITEM_ORGANIZATION_ID).update(() => orgId1);
      await backingProvider
        .getUser(mockUserId, DEFAULT_ITEM_COLLECTION_ID)
        .update(() => collectionId1);
      await backingProvider.getUser(userB, DEFAULT_ITEM_ORGANIZATION_ID).update(() => orgId1);
      await backingProvider.getUser(userB, DEFAULT_ITEM_COLLECTION_ID).update(() => collectionId1);

      let releasePausedUpdate!: () => void;
      const pausedUpdate = new Promise<void>((resolve) => {
        releasePausedUpdate = resolve;
      });
      let notifyPaused!: () => void;
      const didPause = new Promise<void>((resolve) => {
        notifyPaused = resolve;
      });

      const provider = Object.assign(
        mock<StateProvider>({
          getGlobal: (key) => backingProvider.getGlobal(key),
          getActive: (key) => backingProvider.getActive(key),
          getUser: <T>(userId: UserId, key: UserKeyDefinition<T>) => {
            const single = backingProvider.getUser(userId, key);
            if (userId === mockUserId && key === DEFAULT_ITEM_COLLECTION_ID) {
              return {
                ...single,
                update: async (configureState, options) => {
                  notifyPaused();
                  await pausedUpdate;
                  return single.update(configureState, options);
                },
              };
            }
            return single;
          },
        }),
        { activeUserId$ },
      );
      const midSwitchService = new VaultSettingsService(provider, restrictedItemTypesService);

      const writePromise = midSwitchService.setDefaultItemOrganizationId(orgId2);
      await didPause;
      activeUserId$.next(userB);
      releasePausedUpdate();
      await writePromise;

      expect(
        await firstValueFrom(backingProvider.getUser(mockUserId, DEFAULT_ITEM_ORGANIZATION_ID).state$),
      ).toBe(orgId2);
      expect(
        await firstValueFrom(backingProvider.getUser(mockUserId, DEFAULT_ITEM_COLLECTION_ID).state$),
      ).toBeNull();
      expect(
        await firstValueFrom(backingProvider.getUser(userB, DEFAULT_ITEM_ORGANIZATION_ID).state$),
      ).toBe(orgId1);
      expect(
        await firstValueFrom(backingProvider.getUser(userB, DEFAULT_ITEM_COLLECTION_ID).state$),
      ).toBe(collectionId1);
    });

    it("scopes writes to an explicit userId parameter regardless of activeUserId$", async () => {
      const targetUserId = Utils.newGuid() as UserId;
      await accountService.addAccount(targetUserId, {
        email: "target@example.com",
        emailVerified: true,
        name: "Target User",
      });

      await service.setDefaultItemOrganizationId(orgId2, targetUserId);
      await service.setDefaultItemCollectionId(collectionId2, targetUserId);

      expect(
        await firstValueFrom(
          stateProvider.getUser(targetUserId, DEFAULT_ITEM_ORGANIZATION_ID).state$,
        ),
      ).toBe(orgId2);
      expect(
        await firstValueFrom(
          stateProvider.getUser(targetUserId, DEFAULT_ITEM_COLLECTION_ID).state$,
        ),
      ).toBe(collectionId2);
      expect(
        await firstValueFrom(stateProvider.getUser(mockUserId, DEFAULT_ITEM_ORGANIZATION_ID).state$),
      ).toBeNull();
      expect(
        await firstValueFrom(stateProvider.getUser(mockUserId, DEFAULT_ITEM_COLLECTION_ID).state$),
      ).toBeNull();
    });

    it("continues processing subsequent writes after a rejected write", async () => {
      const backingProvider = new FakeStateProvider(accountService);
      let failOnce = true;
      const flakyProvider = Object.assign(
        mock<StateProvider>({
          getGlobal: (key) => backingProvider.getGlobal(key),
          getActive: (key) => backingProvider.getActive(key),
          getUser: <T>(userId: UserId, key: UserKeyDefinition<T>) => {
            const single = backingProvider.getUser(userId, key);
            if (key === DEFAULT_ITEM_ORGANIZATION_ID) {
              return {
                ...single,
                update: async (configureState, options) => {
                  if (failOnce) {
                    failOnce = false;
                    throw new Error("storage failure");
                  }
                  return single.update(configureState, options);
                },
              };
            }
            return single;
          },
        }),
        { activeUserId$: accountService.activeAccount$.pipe(map((account) => account?.id)) },
      );
      const flakyService = new VaultSettingsService(flakyProvider, restrictedItemTypesService);

      await expect(flakyService.setDefaultItemOrganizationId(orgId1)).rejects.toThrow(
        "storage failure",
      );
      await flakyService.setDefaultItemOrganizationId(orgId2);

      expect(
        await firstValueFrom(backingProvider.getUser(mockUserId, DEFAULT_ITEM_ORGANIZATION_ID).state$),
      ).toBe(orgId2);
    });
  });
});
