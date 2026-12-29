import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, NEVER, of, switchMap } from "rxjs";

// This import has been flagged as unallowed for this class. It may be involved in a circular dependency loop.
// eslint-disable-next-line no-restricted-imports
import { CollectionService } from "@bitwarden/admin-console/common";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { OrganizationUserStatusType, PolicyType } from "@bitwarden/common/admin-console/enums";
import {
  Collection,
  CollectionTypes,
  CollectionView,
} from "@bitwarden/common/admin-console/models/collections";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { Policy } from "@bitwarden/common/admin-console/models/domain/policy";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AvatarService } from "@bitwarden/common/auth/abstractions/avatar.service";
import { ProductTierType } from "@bitwarden/common/billing/enums";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { SyncService } from "@bitwarden/common/platform/sync";
import { FakeAccountService, mockAccountServiceWith } from "@bitwarden/common/spec";
import { CollectionId, OrganizationId, PolicyId, UserId } from "@bitwarden/common/types/guid";
import { VaultSettingsService } from "@bitwarden/common/vault/abstractions/vault-settings/vault-settings.service";
import { SelectComponent } from "@bitwarden/components";

import { DefaultItemOwnerSettingsComponent } from "./default-item-owner-settings.component";

function makeOrg(
  id: string,
  name: string,
  overrides: Partial<Pick<Organization, "enabled" | "isMember" | "status">> = {},
): Organization {
  return {
    id: id as OrganizationId,
    name,
    isMember: overrides.isMember ?? true,
    enabled: overrides.enabled ?? true,
    status: overrides.status ?? OrganizationUserStatusType.Confirmed,
    productTierType: ProductTierType.Families,
  } as Organization;
}

function makePolicy(organizationId: string): Policy {
  return {
    id: `policy-${organizationId}` as PolicyId,
    organizationId: organizationId as OrganizationId,
    type: PolicyType.OrganizationDataOwnership,
    enabled: true,
  } as Policy;
}

function makeCollection(
  id: string,
  name: string,
  organizationId: string,
  options: { assigned?: boolean; readOnly?: boolean } = {},
): CollectionView {
  const view = new CollectionView({
    id: id as CollectionId,
    name,
    organizationId: organizationId as OrganizationId,
  });
  view.assigned = options.assigned ?? true;
  view.readOnly = options.readOnly ?? false;
  view.type = CollectionTypes.SharedCollection;
  return view;
}

function makeEncryptedCollection(id: string, organizationId: string): Collection {
  return {
    id: id as CollectionId,
    organizationId: organizationId as OrganizationId,
  } as Collection;
}

describe("DefaultItemOwnerSettingsComponent", () => {
  const user1 = "user-1" as UserId;
  const user2 = "user-2" as UserId;

  let fixture: ComponentFixture<DefaultItemOwnerSettingsComponent>;
  let accountService: FakeAccountService;
  let organizationService: MockProxy<OrganizationService>;
  let collectionService: MockProxy<CollectionService>;
  let policyService: MockProxy<PolicyService>;
  let syncService: MockProxy<SyncService>;
  let vaultSettingsService: MockProxy<VaultSettingsService>;
  let avatarService: MockProxy<AvatarService>;
  let i18nService: MockProxy<I18nService>;
  let logService: MockProxy<LogService>;

  let orgsByUser: Record<UserId, BehaviorSubject<Organization[]>>;
  let collectionsByUser: Record<UserId, BehaviorSubject<CollectionView[]>>;
  let encryptedCollectionsByUser: Record<UserId, BehaviorSubject<Collection[] | null>>;
  let policiesByUser: Record<UserId, BehaviorSubject<Policy[]>>;
  let lastSyncByUser: Record<UserId, BehaviorSubject<Date | null>>;
  let defaultOrgByUser: Record<UserId, BehaviorSubject<OrganizationId | null>>;
  let defaultCollectionByUser: Record<UserId, BehaviorSubject<CollectionId | null>>;

  function getSelectComponents(): SelectComponent<string | null>[] {
    return fixture.debugElement
      .queryAll(By.directive(SelectComponent))
      .map((el) => el.componentInstance as SelectComponent<string | null>);
  }

  function selectOption(select: SelectComponent<string | null>, value: string | null): void {
    const option = select.items()?.find((item) => item.value === value);
    expect(option).toBeDefined();
    select["optionControl"].setValue(option);
  }

  async function render(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  beforeEach(async () => {
    accountService = mockAccountServiceWith(user1, {
      email: "user1@example.com",
      name: "User One",
    });
    await accountService.addAccount(user2, {
      email: "user2@example.com",
      name: "User Two",
    });

    orgsByUser = {
      [user1]: new BehaviorSubject<Organization[]>([
        makeOrg("org-1", "Family Vault"),
        makeOrg("org-2", "Work Vault"),
      ]),
      [user2]: new BehaviorSubject<Organization[]>([makeOrg("org-3", "Second Account Org")]),
    };
    collectionsByUser = {
      [user1]: new BehaviorSubject<CollectionView[]>([
        makeCollection("col-1", "Shared Logins", "org-1"),
        makeCollection("col-ro", "Read Only", "org-1", { readOnly: true }),
        makeCollection("col-unassigned", "Unassigned", "org-1", { assigned: false }),
        makeCollection("col-2", "Work Apps", "org-2"),
      ]),
      [user2]: new BehaviorSubject<CollectionView[]>([
        makeCollection("col-3", "Second Account Collection", "org-3"),
      ]),
    };
    encryptedCollectionsByUser = {
      [user1]: new BehaviorSubject<Collection[] | null>([
        makeEncryptedCollection("col-1", "org-1"),
        makeEncryptedCollection("col-ro", "org-1"),
        makeEncryptedCollection("col-unassigned", "org-1"),
        makeEncryptedCollection("col-2", "org-2"),
      ]),
      [user2]: new BehaviorSubject<Collection[] | null>([
        makeEncryptedCollection("col-3", "org-3"),
      ]),
    };
    policiesByUser = {
      [user1]: new BehaviorSubject<Policy[]>([]),
      [user2]: new BehaviorSubject<Policy[]>([]),
    };
    lastSyncByUser = {
      [user1]: new BehaviorSubject<Date | null>(new Date("2026-01-01T00:00:00.000Z")),
      [user2]: new BehaviorSubject<Date | null>(new Date("2026-01-01T00:00:00.000Z")),
    };
    defaultOrgByUser = {
      [user1]: new BehaviorSubject<OrganizationId | null>(null),
      [user2]: new BehaviorSubject<OrganizationId | null>(null),
    };
    defaultCollectionByUser = {
      [user1]: new BehaviorSubject<CollectionId | null>(null),
      [user2]: new BehaviorSubject<CollectionId | null>(null),
    };

    organizationService = mock<OrganizationService>();
    organizationService.organizations$.mockImplementation((userId) => orgsByUser[userId]);

    collectionService = mock<CollectionService>();
    collectionService.decryptedCollections$.mockImplementation(
      (userId) => collectionsByUser[userId],
    );
    collectionService.encryptedCollections$.mockImplementation(
      (userId) => encryptedCollectionsByUser[userId],
    );

    policyService = mock<PolicyService>();
    policyService.policiesByType$.mockImplementation((_type, userId) => policiesByUser[userId]);
    policyService.policyAppliesToUser$.mockImplementation((_type, userId) =>
      of(policiesByUser[userId].value.length > 0),
    );

    syncService = mock<SyncService>();
    syncService.lastSync$.mockImplementation((userId) => lastSyncByUser[userId]);

    const activeDefaultOrg$ = accountService.activeAccount$.pipe(
      switchMap((account) => (account ? defaultOrgByUser[account.id] : of(null))),
    );
    const activeDefaultCollection$ = accountService.activeAccount$.pipe(
      switchMap((account) => (account ? defaultCollectionByUser[account.id] : of(null))),
    );
    vaultSettingsService = mock<VaultSettingsService>();
    Object.assign(vaultSettingsService, {
      defaultItemOrganizationId$: activeDefaultOrg$,
      defaultItemCollectionId$: activeDefaultCollection$,
    });
    vaultSettingsService.setDefaultItemOrganizationId.mockImplementation(async (value, userId) => {
      const targetUserId = userId ?? accountService.activeUserId;
      defaultOrgByUser[targetUserId].next(value);
      if (value == null) {
        defaultCollectionByUser[targetUserId].next(null);
      }
    });
    vaultSettingsService.setDefaultItemCollectionId.mockImplementation(async (value, userId) => {
      const targetUserId = userId ?? accountService.activeUserId;
      defaultCollectionByUser[targetUserId].next(value);
    });

    avatarService = mock<AvatarService>();
    avatarService.getUserAvatarColor$.mockReturnValue(of("#175ddc"));

    i18nService = mock<I18nService>();
    i18nService.collator = {
      compare: (a: string, b: string) => a.localeCompare(b),
    } as Intl.Collator;
    i18nService.t.mockImplementation((key: string) => key);

    logService = mock<LogService>();

    await TestBed.configureTestingModule({
      imports: [DefaultItemOwnerSettingsComponent],
      providers: [
        { provide: AccountService, useValue: accountService },
        { provide: OrganizationService, useValue: organizationService },
        { provide: CollectionService, useValue: collectionService },
        { provide: PolicyService, useValue: policyService },
        { provide: SyncService, useValue: syncService },
        { provide: VaultSettingsService, useValue: vaultSettingsService },
        { provide: AvatarService, useValue: avatarService },
        { provide: I18nService, useValue: i18nService },
        { provide: LogService, useValue: logService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(DefaultItemOwnerSettingsComponent);
  });

  it("initializes owner and collection dropdowns with saved valid values", async () => {
    defaultOrgByUser[user1].next("org-1" as OrganizationId);
    defaultCollectionByUser[user1].next("col-1" as CollectionId);

    await render();

    const [ownerSelect, collectionSelect] = getSelectComponents();
    expect(ownerSelect.selectedOption()?.value).toBe("org-1");
    expect(ownerSelect.items().map((item) => item.value)).toEqual([null, "org-1", "org-2"]);
    expect(collectionSelect.selectedOption()?.value).toBe("col-1");
    expect(collectionSelect.items().map((item) => [item.label, item.value])).toEqual([
      ["noDefaultCollection", null],
      ["Shared Logins", "col-1"],
    ]);
  });

  it("does not auto-reset stored organization before initial sync completes", async () => {
    lastSyncByUser[user1].next(null);
    defaultOrgByUser[user1].next("deleted-org" as OrganizationId);
    defaultCollectionByUser[user1].next("col-1" as CollectionId);

    await render();

    const [ownerSelect] = getSelectComponents();
    expect(ownerSelect.selectedOption()?.value).toBeNull();
    expect(vaultSettingsService.setDefaultItemOrganizationId).not.toHaveBeenCalled();
  });

  it("resets stored organization after sync completes when organization is deleted or disabled", async () => {
    defaultOrgByUser[user1].next("deleted-org" as OrganizationId);
    defaultCollectionByUser[user1].next("col-1" as CollectionId);

    await render();

    const [ownerSelect] = getSelectComponents();
    expect(ownerSelect.selectedOption()?.value).toBeNull();
    expect(vaultSettingsService.setDefaultItemOrganizationId).toHaveBeenCalledWith(null, user1);
  });

  it("does not auto-reset stale collection before initial sync completes", async () => {
    lastSyncByUser[user1].next(null);
    defaultOrgByUser[user1].next("org-1" as OrganizationId);
    defaultCollectionByUser[user1].next("col-ro" as CollectionId);

    await render();

    const [, collectionSelect] = getSelectComponents();
    expect(collectionSelect.selectedOption()?.value).toBeNull();
    expect(vaultSettingsService.setDefaultItemCollectionId).not.toHaveBeenCalled();
  });

  it("ignores and resets read-only or unassigned saved collections after sync completes", async () => {
    defaultOrgByUser[user1].next("org-1" as OrganizationId);
    defaultCollectionByUser[user1].next("col-ro" as CollectionId);

    await render();

    const [ownerSelect, collectionSelect] = getSelectComponents();
    expect(ownerSelect.selectedOption()?.value).toBe("org-1");
    expect(collectionSelect.selectedOption()?.value).toBeNull();
    expect(vaultSettingsService.setDefaultItemCollectionId).toHaveBeenCalledWith(null, user1);
  });

  it("hides My vault and filters owner options to policy-enforcing orgs without clearing saved non-policy org", async () => {
    policiesByUser[user1].next([makePolicy("org-2")]);
    defaultOrgByUser[user1].next("org-1" as OrganizationId);
    defaultCollectionByUser[user1].next("col-1" as CollectionId);

    await render();

    const [ownerSelect, collectionSelect] = getSelectComponents();
    expect(ownerSelect.items().map((item) => item.value)).toEqual(["org-2"]);
    expect(ownerSelect.selectedOption()?.value).toBe("org-2");
    expect(collectionSelect.items().map((item) => item.value)).toEqual([null, "col-2"]);
    expect(collectionSelect.selectedOption()?.value).toBeNull();
    expect(vaultSettingsService.setDefaultItemOrganizationId).not.toHaveBeenCalled();
    expect(vaultSettingsService.setDefaultItemCollectionId).not.toHaveBeenCalled();
  });

  it("persists auto-selected policy org before collection when picking a collection with null saved org", async () => {
    policiesByUser[user1].next([makePolicy("org-2")]);
    defaultOrgByUser[user1].next(null);

    const callOrder: string[] = [];
    vaultSettingsService.setDefaultItemOrganizationId.mockImplementation(async (orgId) => {
      callOrder.push(`org:${orgId}`);
      defaultOrgByUser[accountService.activeUserId].next(orgId);
    });
    vaultSettingsService.setDefaultItemCollectionId.mockImplementation(async (colId) => {
      callOrder.push(`col:${colId}`);
      defaultCollectionByUser[accountService.activeUserId].next(colId);
    });

    await render();

    const [, collectionSelect] = getSelectComponents();
    selectOption(collectionSelect, "col-2");
    await fixture.whenStable();

    expect(callOrder).toEqual(["org:org-2", "col:col-2"]);
  });

  it("persists auto-selected policy org before collection when saved org is a non-policy org", async () => {
    policiesByUser[user1].next([makePolicy("org-2")]);
    defaultOrgByUser[user1].next("org-1" as OrganizationId);

    const callOrder: string[] = [];
    vaultSettingsService.setDefaultItemOrganizationId.mockImplementation(async (orgId) => {
      callOrder.push(`org:${orgId}`);
      defaultOrgByUser[accountService.activeUserId].next(orgId);
    });
    vaultSettingsService.setDefaultItemCollectionId.mockImplementation(async (colId) => {
      callOrder.push(`col:${colId}`);
      defaultCollectionByUser[accountService.activeUserId].next(colId);
    });

    await render();

    const [, collectionSelect] = getSelectComponents();
    selectOption(collectionSelect, "col-2");
    await fixture.whenStable();

    expect(callOrder).toEqual(["org:org-2", "col:col-2"]);
  });

  it("persists owner and collection selections through select controls and resets collection on org change", async () => {
    await render();

    const [ownerSelect] = getSelectComponents();
    selectOption(ownerSelect, "org-1");
    await render();
    expect(vaultSettingsService.setDefaultItemOrganizationId).toHaveBeenCalledWith("org-1", user1);

    const [, collectionSelect] = getSelectComponents();
    selectOption(collectionSelect, "col-1");
    await fixture.whenStable();
    expect(vaultSettingsService.setDefaultItemCollectionId).toHaveBeenCalledWith("col-1", user1);

    selectOption(ownerSelect, "org-2");
    await render();
    expect(getSelectComponents()[1].selectedOption()?.value).toBeNull();
    expect(vaultSettingsService.setDefaultItemOrganizationId).toHaveBeenCalledWith("org-2", user1);
  });

  it("wraps controls in bit-card when showCard is true", async () => {
    fixture.componentRef.setInput("showCard", true);
    await render();

    expect(fixture.nativeElement.querySelector("bit-card")).not.toBeNull();
  });

  it("reloads defaults when the active account switches", async () => {
    defaultOrgByUser[user1].next("org-1" as OrganizationId);
    defaultCollectionByUser[user1].next("col-1" as CollectionId);
    defaultOrgByUser[user2].next("org-3" as OrganizationId);
    defaultCollectionByUser[user2].next("col-3" as CollectionId);

    await render();
    let [ownerSelect, collectionSelect] = getSelectComponents();
    expect(ownerSelect.selectedOption()?.value).toBe("org-1");
    expect(collectionSelect.selectedOption()?.value).toBe("col-1");

    await accountService.switchAccount(user2);
    await render();
    [ownerSelect, collectionSelect] = getSelectComponents();
    expect(ownerSelect.selectedOption()?.value).toBe("org-3");
    expect(collectionSelect.selectedOption()?.value).toBe("col-3");
  });

  it("renders nothing when the user has no confirmed enabled organizations", async () => {
    orgsByUser[user1].next([
      makeOrg("org-disabled", "Disabled", { enabled: false }),
      makeOrg("org-invited", "Invited", { status: OrganizationUserStatusType.Invited }),
      makeOrg("org-non-member", "Non-Member", { isMember: false }),
    ]);

    await render();

    expect(fixture.nativeElement.querySelector("bit-form-field")).toBeNull();
  });

  it("does not wipe defaultItemCollectionId on transient decryption failure and restores selection once decrypted", async () => {
    defaultOrgByUser[user1].next("org-1" as OrganizationId);
    defaultCollectionByUser[user1].next("col-1" as CollectionId);
    const decrypted = collectionsByUser[user1].value;
    collectionsByUser[user1].next([]);

    await render();

    expect(vaultSettingsService.setDefaultItemCollectionId).not.toHaveBeenCalled();

    collectionsByUser[user1].next(decrypted);
    await render();

    const [, collectionSelect] = getSelectComponents();
    expect(collectionSelect.selectedOption()?.value).toBe("col-1");
    expect(vaultSettingsService.setDefaultItemCollectionId).not.toHaveBeenCalled();
  });

  it("stays reactive when organizations, collections, and policies change after initial mount", async () => {
    orgsByUser[user1].next([]);
    collectionsByUser[user1].next([]);
    encryptedCollectionsByUser[user1].next([]);
    lastSyncByUser[user1].next(null);
    defaultOrgByUser[user1].next("org-1" as OrganizationId);
    defaultCollectionByUser[user1].next("col-1" as CollectionId);

    await render();
    expect(fixture.nativeElement.querySelector("bit-form-field")).toBeNull();

    orgsByUser[user1].next([makeOrg("org-1", "Family Vault"), makeOrg("org-2", "Work Vault")]);
    encryptedCollectionsByUser[user1].next([
      makeEncryptedCollection("col-1", "org-1"),
      makeEncryptedCollection("col-2", "org-2"),
    ]);
    collectionsByUser[user1].next([
      makeCollection("col-1", "Shared Logins", "org-1"),
      makeCollection("col-2", "Work Apps", "org-2"),
    ]);
    await render();

    let [ownerSelect, collectionSelect] = getSelectComponents();
    expect(ownerSelect.selectedOption()?.value).toBe("org-1");
    expect(collectionSelect.selectedOption()?.value).toBe("col-1");

    policiesByUser[user1].next([makePolicy("org-2")]);
    await render();

    [ownerSelect, collectionSelect] = getSelectComponents();
    expect(ownerSelect.items().map((item) => item.value)).toEqual(["org-2"]);
    expect(ownerSelect.selectedOption()?.value).toBe("org-2");
    expect(collectionSelect.selectedOption()?.value).toBeNull();
    expect(vaultSettingsService.setDefaultItemOrganizationId).not.toHaveBeenCalled();
    expect(vaultSettingsService.setDefaultItemCollectionId).not.toHaveBeenCalled();
  });

  it("does not clobber an in-flight user edit when settings streams emit mid-save", async () => {
    defaultOrgByUser[user1].next("org-1" as OrganizationId);
    defaultCollectionByUser[user1].next("col-1" as CollectionId);

    let resolveSave!: () => void;
    vaultSettingsService.setDefaultItemOrganizationId.mockImplementation(
      (value) =>
        new Promise<void>((resolve) => {
          resolveSave = () => {
            defaultOrgByUser[user1].next(value);
            resolve();
          };
        }),
    );

    await render();
    const [ownerSelect] = getSelectComponents();
    selectOption(ownerSelect, "org-2");
    defaultCollectionByUser[user1].next(null);
    await render();

    expect(getSelectComponents()[0].selectedOption()?.value).toBe("org-2");

    resolveSave();
    await render();

    expect(getSelectComponents()[0].selectedOption()?.value).toBe("org-2");
  });

  it("does not revert an org switch or persist a stale collection when collection selection is immediately followed by an org change", async () => {
    policiesByUser[user1].next([makePolicy("org-1"), makePolicy("org-2")]);
    defaultOrgByUser[user1].next(null);

    const callOrder: string[] = [];
    vaultSettingsService.setDefaultItemOrganizationId.mockImplementation(async (orgId) => {
      callOrder.push(`org:${orgId}`);
      defaultOrgByUser[accountService.activeUserId].next(orgId);
    });
    vaultSettingsService.setDefaultItemCollectionId.mockImplementation(async (colId) => {
      callOrder.push(`col:${colId}`);
      defaultCollectionByUser[accountService.activeUserId].next(colId);
    });

    await render();

    const [ownerSelect, collectionSelect] = getSelectComponents();
    selectOption(collectionSelect, "col-1");
    selectOption(ownerSelect, "org-2");
    await render();

    expect(callOrder).toEqual(["org:org-2"]);
    expect(defaultOrgByUser[user1].value).toBe("org-2");
    expect(defaultCollectionByUser[user1].value).toBeNull();
    expect(getSelectComponents()[0].selectedOption()?.value).toBe("org-2");
  });

  it("recovers from a rejected user-edit write so subsequent edits still persist", async () => {
    defaultOrgByUser[user1].next(null);
    vaultSettingsService.setDefaultItemOrganizationId.mockRejectedValueOnce(new Error("disk full"));

    await render();

    const [ownerSelect] = getSelectComponents();
    selectOption(ownerSelect, "org-1");
    await render();

    expect(logService.error).toHaveBeenCalled();
    expect(defaultOrgByUser[user1].value).toBeNull();

    selectOption(ownerSelect, "org-2");
    await render();

    expect(vaultSettingsService.setDefaultItemOrganizationId).toHaveBeenNthCalledWith(
      2,
      "org-2",
      user1,
    );
    expect(defaultOrgByUser[user1].value).toBe("org-2");
  });

  it("recovers from a rejected snapshot cleanup write so subsequent snapshots still apply", async () => {
    defaultOrgByUser[user1].next("deleted-org" as OrganizationId);
    vaultSettingsService.setDefaultItemOrganizationId.mockRejectedValueOnce(
      new Error("cleanup failed"),
    );

    await render();

    expect(logService.error).toHaveBeenCalled();

    defaultOrgByUser[user1].next("org-1" as OrganizationId);
    defaultCollectionByUser[user1].next("col-1" as CollectionId);
    await render();

    const [ownerSelect, collectionSelect] = getSelectComponents();
    expect(ownerSelect.selectedOption()?.value).toBe("org-1");
    expect(collectionSelect.selectedOption()?.value).toBe("col-1");
  });

  it("passes captured userId on user edits and does not hang when defaultItemOrganizationId$ stops emitting", async () => {
    policiesByUser[user1].next([makePolicy("org-2")]);
    defaultOrgByUser[user1].next(null);

    const callOrder: string[] = [];
    vaultSettingsService.setDefaultItemOrganizationId.mockImplementation(async (orgId, userId) => {
      callOrder.push(`org:${orgId}:${userId}`);
    });
    vaultSettingsService.setDefaultItemCollectionId.mockImplementation(async (colId, userId) => {
      callOrder.push(`col:${colId}:${userId}`);
    });

    await render();

    // Simulate ActiveUserState ceasing to emit upon logout.
    Object.defineProperty(vaultSettingsService, "defaultItemOrganizationId$", {
      value: NEVER,
      configurable: true,
    });

    const [, collectionSelect] = getSelectComponents();
    selectOption(collectionSelect, "col-2");
    await fixture.whenStable();

    expect(callOrder).toEqual(["org:org-2:user-1", "col:col-2:user-1"]);
  });

  it("bails out without writing when a user edit fires while logged out", async () => {
    await render();

    accountService.activeAccountSubject.next(null);
    await render();

    const state = fixture.componentInstance["state"];
    state.form.controls.organizationId.setValue("org-1" as OrganizationId);
    state.form.controls.collectionId.setValue("col-1" as CollectionId);
    await fixture.whenStable();

    expect(vaultSettingsService.setDefaultItemOrganizationId).not.toHaveBeenCalled();
    expect(vaultSettingsService.setDefaultItemCollectionId).not.toHaveBeenCalled();
  });

  it("replays a snapshot that arrived during an in-flight edit once the edit completes", async () => {
    defaultOrgByUser[user1].next("org-1" as OrganizationId);
    defaultCollectionByUser[user1].next("col-1" as CollectionId);

    let resolveSave!: () => void;
    vaultSettingsService.setDefaultItemOrganizationId.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveSave = resolve;
        }),
    );

    await render();

    const [ownerSelect] = getSelectComponents();
    selectOption(ownerSelect, "org-2");
    // Concurrent policy update arrives while the org write is still in flight.
    policiesByUser[user1].next([makePolicy("org-1")]);
    await render();

    expect(fixture.componentInstance["state"].form.controls.organizationId.value).toBe("org-2");

    resolveSave();
    await render();

    expect(
      getSelectComponents()[0]
        .items()
        .map((item) => item.value),
    ).toEqual(["org-1"]);
    expect(getSelectComponents()[0].selectedOption()?.value).toBe("org-1");
  });
});
