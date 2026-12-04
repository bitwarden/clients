import { signal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { BehaviorSubject, firstValueFrom } from "rxjs";

import { CollectionService } from "@bitwarden/admin-console/common";
import { ViewCacheService } from "@bitwarden/angular/platform/view-cache";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { CollectionView } from "@bitwarden/common/admin-console/models/collections";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AvatarService } from "@bitwarden/common/auth/abstractions/avatar.service";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import {
  FakeAccountService,
  FakeStateProvider,
  mockAccountServiceWith,
} from "@bitwarden/common/spec";
import { OrganizationId, UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { FolderService } from "@bitwarden/common/vault/abstractions/folder/folder.service.abstraction";
import { CipherType } from "@bitwarden/common/vault/enums";
import { TreeNode } from "@bitwarden/common/vault/models/domain/tree-node";
import { FolderView } from "@bitwarden/common/vault/models/view/folder.view";
import {
  RestrictedCipherType,
  RestrictedItemTypesService,
} from "@bitwarden/common/vault/services/restricted-item-types.service";
import { StateProvider } from "@bitwarden/state";

import { VaultPopupListTableFiltersService } from "./vault-popup-list-table-filters.service";

const USER_ID = "userId" as UserId;

const restricted$ = new BehaviorSubject<RestrictedCipherType[]>([]);
const featureFlag$ = new BehaviorSubject<boolean>(false);
const cipherListViews$ = new BehaviorSubject<{ type: CipherType }[]>([]);
const folderViews$ = new BehaviorSubject<FolderView[]>([]);
let accountService: FakeAccountService;
let stateProvider: FakeStateProvider;

function setUpService(): VaultPopupListTableFiltersService {
  restricted$.next([]);
  featureFlag$.next(false);
  cipherListViews$.next([]);
  folderViews$.next([]);
  accountService = mockAccountServiceWith(USER_ID);
  stateProvider = new FakeStateProvider(accountService);

  TestBed.configureTestingModule({
    providers: [
      VaultPopupListTableFiltersService,
      {
        provide: AccountService,
        useValue: accountService,
      },
      {
        provide: StateProvider,
        useValue: stateProvider,
      },
      {
        provide: CipherService,
        useValue: { cipherListViews$: () => cipherListViews$ },
      },
      {
        provide: RestrictedItemTypesService,
        useValue: { restricted$, isCipherRestricted: jest.fn().mockReturnValue(false) },
      },
      {
        provide: ConfigService,
        useValue: { getFeatureFlag$: jest.fn(() => featureFlag$) },
      },
      {
        provide: I18nService,
        useValue: { t: (key: string) => key },
      },
      {
        provide: FolderService,
        useValue: { folderViews$: () => folderViews$ },
      },
      {
        provide: OrganizationService,
        useValue: {
          memberOrganizations$: () => new BehaviorSubject([]),
          organizations$: new BehaviorSubject([]),
        },
      },
      {
        provide: CollectionService,
        useValue: {
          decryptedCollections$: () => new BehaviorSubject([]),
          getAllNested: jest.fn(() => [] as TreeNode<CollectionView>[][]),
        },
      },
      {
        provide: PolicyService,
        useValue: { policyAppliesToUser$: jest.fn(() => new BehaviorSubject(false)) },
      },
      {
        provide: AvatarService,
        useValue: { getUserAvatarColor$: () => new BehaviorSubject(undefined) },
      },
      {
        provide: ViewCacheService,
        useValue: {
          signal: jest.fn(() => {
            const s = signal({});
            s.set = (v: object) => s.update(() => v);
            return s;
          }),
        },
      },
    ],
  });

  return TestBed.inject(VaultPopupListTableFiltersService);
}

describe("VaultPopupListTableFiltersService — cipherTypes$", () => {
  let service: VaultPopupListTableFiltersService;

  beforeEach(() => {
    service = setUpService();
  });

  it("returns only cipher types present in the vault", async () => {
    cipherListViews$.next([{ type: CipherType.Login }, { type: CipherType.SecureNote }] as {
      type: CipherType;
    }[]);

    const types = await firstValueFrom(service.cipherTypes$);
    expect(types.map((t) => t.value)).toEqual([CipherType.Login, CipherType.SecureNote]);
  });

  it("returns all unrestricted cipher types present in the vault", async () => {
    cipherListViews$.next([
      { type: CipherType.Login },
      { type: CipherType.Card },
      { type: CipherType.Identity },
      { type: CipherType.SecureNote },
      { type: CipherType.SshKey },
    ] as { type: CipherType }[]);

    const types = await firstValueFrom(service.cipherTypes$);
    expect(types.map((t) => t.value)).toEqual([
      CipherType.Login,
      CipherType.Card,
      CipherType.Identity,
      CipherType.SecureNote,
      CipherType.SshKey,
    ]);
  });

  it("excludes restricted cipher types even when present in the vault", async () => {
    cipherListViews$.next([{ type: CipherType.Login }, { type: CipherType.Card }] as {
      type: CipherType;
    }[]);
    restricted$.next([{ cipherType: CipherType.Card, allowViewOrgIds: [] }]);

    const types = await firstValueFrom(service.cipherTypes$);
    expect(types.map((t) => t.value)).toEqual([CipherType.Login]);
  });

  it("excludes cipher types not in the vault even when unrestricted", async () => {
    cipherListViews$.next([{ type: CipherType.Login }] as { type: CipherType }[]);

    const types = await firstValueFrom(service.cipherTypes$);
    expect(types.map((t) => t.value)).not.toContain(CipherType.Card);
    expect(types.map((t) => t.value)).not.toContain(CipherType.Identity);
    expect(types.map((t) => t.value)).not.toContain(CipherType.SshKey);
  });

  it("excludes BankAccount type when PM32009NewItemTypes flag is disabled", async () => {
    cipherListViews$.next([{ type: CipherType.BankAccount }] as { type: CipherType }[]);
    featureFlag$.next(false);

    const types = await firstValueFrom(service.cipherTypes$);
    expect(types.map((t) => t.value)).not.toContain(CipherType.BankAccount);
  });

  it("includes BankAccount type when PM32009NewItemTypes flag is enabled and items are present", async () => {
    featureFlag$.next(true);
    cipherListViews$.next([{ type: CipherType.BankAccount }] as { type: CipherType }[]);

    const types = await firstValueFrom(service.cipherTypes$);
    expect(types.map((t) => t.value)).toContain(CipherType.BankAccount);
  });
});

describe("VaultPopupListTableFiltersService — per-vault filters", () => {
  const ORG_A = "6b0a3a9c-0b5e-4d8d-9a43-1f0c5e0e7a11" as OrganizationId;

  let service: VaultPopupListTableFiltersService;

  const settle = () => new Promise((resolve) => setTimeout(resolve));

  beforeEach(() => {
    service = setUpService();
  });

  it("starts with an empty selection", () => {
    expect(service.filterSelection()).toEqual({});
    expect(service.hasFilterApplied()).toBe(false);
  });

  it("reports the selection the table set, including a contributed chip's", () => {
    service.setFilterSelection({
      cipherType: CipherType.Login,
      folder: ["folder-1"],
      contributed: { phished: ["pending"] },
    });

    expect(service.filterSelection()).toEqual({
      organizationIds: [],
      collectionIds: [],
      folderIds: ["folder-1"],
      cipherType: CipherType.Login,
      contributedFilterIds: { phished: ["pending"] },
    });
    expect(service.hasFilterApplied()).toBe(true);
  });

  it("reports no filter once the selection is cleared", () => {
    service.setFilterSelection({ cipherType: CipherType.Login });
    service.setFilterSelection({});

    expect(service.hasFilterApplied()).toBe(false);
  });

  it("stores All items as a selected vault of null", async () => {
    await service.setCachedVaultScopeId(ORG_A);

    await service.setCachedVaultScopeId(null);
    await settle();

    expect(service.cachedVaultScopeId()).toBeNull();
    expect(await service.storedVaultScopeId()).toBeNull();
  });

  it("stores an organization's My items with its collection segment, and clears it on the next selection", async () => {
    await service.setCachedVaultScopeId(ORG_A, "my-items");
    await settle();
    expect(service.cachedVaultScopeCollection()).toBe("my-items");
    expect(await service.storedVaultScopeCollection()).toBe("my-items");

    await service.setCachedVaultScopeId(ORG_A);
    await settle();
    expect(service.cachedVaultScopeCollection()).toBeNull();
    expect(await service.storedVaultScopeCollection()).toBeNull();
  });
});
