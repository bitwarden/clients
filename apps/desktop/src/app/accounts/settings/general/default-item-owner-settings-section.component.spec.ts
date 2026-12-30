import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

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
import { SyncService } from "@bitwarden/common/platform/sync";
import { mockAccountServiceWith } from "@bitwarden/common/spec";
import { CollectionId, OrganizationId, PolicyId, UserId } from "@bitwarden/common/types/guid";
import { VaultSettingsService } from "@bitwarden/common/vault/abstractions/vault-settings/vault-settings.service";
import { SelectComponent } from "@bitwarden/components";

import { SETTINGS_STATE_PAGES, SettingsStateService } from "../definitions/settings-state.service";

import { DefaultItemOwnerSettingsSectionComponent } from "./default-item-owner-settings-section.component";
import { GENERAL_SETTINGS_SECTIONS } from "./general-settings.sections";

function makeOrg(
  id: string,
  name: string,
  overrides: Partial<Pick<Organization, "enabled" | "isMember" | "status">> = {},
): Organization {
  return {
    id: id as OrganizationId,
    name,
    enabled: overrides.enabled ?? true,
    isMember: overrides.isMember ?? true,
    status: overrides.status ?? OrganizationUserStatusType.Confirmed,
    productTierType: ProductTierType.Families,
  } as Organization;
}

function makePolicy(organizationId: string): Policy {
  return {
    id: `pol-${organizationId}` as PolicyId,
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

describe("DefaultItemOwnerSettingsSectionComponent", () => {
  const userId = "user-1" as UserId;
  const section = GENERAL_SETTINGS_SECTIONS.find(
    (s) => s.component === DefaultItemOwnerSettingsSectionComponent,
  )!;

  let fixture: ComponentFixture<DefaultItemOwnerSettingsSectionComponent>;
  let settingsState: SettingsStateService;
  let orgs$: BehaviorSubject<Organization[]>;
  let collections$: BehaviorSubject<CollectionView[]>;
  let encryptedCollections$: BehaviorSubject<Collection[] | null>;
  let policies$: BehaviorSubject<Policy[]>;
  let lastSync$: BehaviorSubject<Date | null>;
  let savedOrgId$: BehaviorSubject<OrganizationId | null>;
  let savedCollectionId$: BehaviorSubject<CollectionId | null>;
  let organizationService: MockProxy<OrganizationService>;
  let collectionService: MockProxy<CollectionService>;
  let policyService: MockProxy<PolicyService>;
  let syncService: MockProxy<SyncService>;
  let vaultSettingsService: MockProxy<VaultSettingsService>;
  let avatarService: MockProxy<AvatarService>;
  let i18nService: MockProxy<I18nService>;

  function getRow(id: "defaultItemOwner" | "defaultItemCollection"): HTMLElement {
    return fixture.nativeElement.querySelector(`#setting-${id}`)!;
  }

  function getSelect(
    id: "defaultItemOwner" | "defaultItemCollection",
  ): SelectComponent<string | null> {
    return fixture.debugElement.query(By.css(`#setting-${id}`)).query(By.directive(SelectComponent))
      .componentInstance as SelectComponent<string | null>;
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
    orgs$ = new BehaviorSubject<Organization[]>([]);
    collections$ = new BehaviorSubject<CollectionView[]>([
      makeCollection("col-1", "Shared Logins", "org-1"),
      makeCollection("col-2", "Work Apps", "org-2"),
    ]);
    encryptedCollections$ = new BehaviorSubject<Collection[] | null>([
      makeEncryptedCollection("col-1", "org-1"),
      makeEncryptedCollection("col-2", "org-2"),
    ]);
    policies$ = new BehaviorSubject<Policy[]>([]);
    lastSync$ = new BehaviorSubject<Date | null>(new Date("2026-01-01T00:00:00.000Z"));
    savedOrgId$ = new BehaviorSubject<OrganizationId | null>(null);
    savedCollectionId$ = new BehaviorSubject<CollectionId | null>(null);

    organizationService = mock<OrganizationService>();
    organizationService.organizations$.mockReturnValue(orgs$);

    collectionService = mock<CollectionService>();
    collectionService.decryptedCollections$.mockReturnValue(collections$);
    collectionService.encryptedCollections$.mockReturnValue(encryptedCollections$);

    policyService = mock<PolicyService>();
    policyService.policiesByType$.mockReturnValue(policies$);

    syncService = mock<SyncService>();
    syncService.lastSync$.mockReturnValue(lastSync$);

    vaultSettingsService = mock<VaultSettingsService>();
    Object.assign(vaultSettingsService, {
      defaultItemOrganizationId$: savedOrgId$,
      defaultItemCollectionId$: savedCollectionId$,
    });
    vaultSettingsService.setDefaultItemOrganizationId.mockImplementation(async (value) => {
      savedOrgId$.next(value);
      if (value == null) {
        savedCollectionId$.next(null);
      }
    });
    vaultSettingsService.setDefaultItemCollectionId.mockImplementation(async (value) => {
      savedCollectionId$.next(value);
    });

    avatarService = mock<AvatarService>();
    avatarService.getUserAvatarColor$.mockReturnValue(of("#175ddc"));

    i18nService = mock<I18nService>();
    i18nService.collator = {
      compare: (a: string, b: string) => a.localeCompare(b),
    } as Intl.Collator;
    i18nService.t.mockImplementation((key: string) => key);

    await TestBed.configureTestingModule({
      imports: [DefaultItemOwnerSettingsSectionComponent],
      providers: [
        SettingsStateService,
        { provide: SETTINGS_STATE_PAGES, useValue: [{ id: "general", sections: [section] }] },
        { provide: AccountService, useValue: mockAccountServiceWith(userId) },
        { provide: OrganizationService, useValue: organizationService },
        { provide: CollectionService, useValue: collectionService },
        { provide: PolicyService, useValue: policyService },
        { provide: SyncService, useValue: syncService },
        { provide: VaultSettingsService, useValue: vaultSettingsService },
        { provide: AvatarService, useValue: avatarService },
        { provide: I18nService, useValue: i18nService },
      ],
    }).compileComponents();

    settingsState = TestBed.inject(SettingsStateService);
    fixture = TestBed.createComponent(DefaultItemOwnerSettingsSectionComponent);
    await render();
  });

  it("renders owner and collection rows using app-settings-select inside bit-control-card with setting ids", () => {
    const ownerRow = getRow("defaultItemOwner");
    const collectionRow = getRow("defaultItemCollection");

    expect(ownerRow.tagName.toLowerCase()).toBe("app-settings-select");
    expect(ownerRow.querySelector("bit-control-card")).not.toBeNull();
    expect(collectionRow.tagName.toLowerCase()).toBe("app-settings-select");
    expect(collectionRow.querySelector("bit-control-card")).not.toBeNull();
  });

  it("hides both settings when the user has no confirmed enabled organizations", async () => {
    orgs$.next([
      makeOrg("org-disabled", "Disabled", { enabled: false }),
      makeOrg("org-invited", "Invited", { status: OrganizationUserStatusType.Invited }),
    ]);
    await render();

    expect(settingsState.isVisible()("defaultItemOwner")).toBe(false);
    expect(settingsState.isVisible()("defaultItemCollection")).toBe(false);
    expect(getRow("defaultItemOwner").classList).toContain("tw-hidden");
    expect(getRow("defaultItemCollection").classList).toContain("tw-hidden");
  });

  it("shows only defaultItemOwner when personal vault is selected", async () => {
    orgs$.next([makeOrg("org-1", "Family")]);
    savedOrgId$.next(null);
    await render();

    expect(settingsState.isVisible()("defaultItemOwner")).toBe(true);
    expect(settingsState.isVisible()("defaultItemCollection")).toBe(false);
    expect(getRow("defaultItemOwner").classList).toContain("tw-block");
    expect(getRow("defaultItemCollection").classList).toContain("tw-hidden");
  });

  it("shows both settings with noDefaultCollection option when a valid organization is saved", async () => {
    orgs$.next([makeOrg("org-1", "Family")]);
    savedOrgId$.next("org-1" as OrganizationId);
    savedCollectionId$.next("col-1" as CollectionId);
    await render();

    expect(settingsState.isVisible()("defaultItemOwner")).toBe(true);
    expect(settingsState.isVisible()("defaultItemCollection")).toBe(true);
    expect(getRow("defaultItemOwner").classList).toContain("tw-block");
    expect(getRow("defaultItemCollection").classList).toContain("tw-block");
    expect(
      getSelect("defaultItemCollection")
        .items()
        .map((item) => [item.label, item.value]),
    ).toEqual([
      ["noDefaultCollection", null],
      ["Shared Logins", "col-1"],
    ]);
    expect(getSelect("defaultItemCollection").selectedOption()?.value).toBe("col-1");
  });

  it("handles mixed policy orgs by auto-selecting the policy org and persisting it before a chosen collection", async () => {
    orgs$.next([makeOrg("org-1", "Family"), makeOrg("org-2", "Work")]);
    policies$.next([makePolicy("org-2")]);
    savedOrgId$.next("org-1" as OrganizationId);

    const callOrder: string[] = [];
    vaultSettingsService.setDefaultItemOrganizationId.mockImplementation(async (orgId) => {
      callOrder.push(`org:${orgId}`);
      savedOrgId$.next(orgId);
    });
    vaultSettingsService.setDefaultItemCollectionId.mockImplementation(async (colId) => {
      callOrder.push(`col:${colId}`);
      savedCollectionId$.next(colId);
    });

    await render();

    expect(settingsState.isVisible()("defaultItemOwner")).toBe(true);
    expect(settingsState.isVisible()("defaultItemCollection")).toBe(true);
    expect(
      getSelect("defaultItemOwner")
        .items()
        .map((item) => item.value),
    ).toEqual(["org-2"]);
    expect(getSelect("defaultItemOwner").selectedOption()?.value).toBe("org-2");
    expect(vaultSettingsService.setDefaultItemOrganizationId).not.toHaveBeenCalled();

    selectOption(getSelect("defaultItemCollection"), "col-2");
    await render();

    expect(callOrder).toEqual(["org:org-2", "col:col-2"]);
  });

  it("serializes writes so switching org immediately after selecting a collection does not persist the stale collection", async () => {
    orgs$.next([makeOrg("org-1", "Family"), makeOrg("org-2", "Work")]);
    policies$.next([makePolicy("org-1"), makePolicy("org-2")]);
    savedOrgId$.next(null);

    const callOrder: string[] = [];
    vaultSettingsService.setDefaultItemOrganizationId.mockImplementation(async (orgId) => {
      callOrder.push(`org:${orgId}`);
      savedOrgId$.next(orgId);
    });
    vaultSettingsService.setDefaultItemCollectionId.mockImplementation(async (colId) => {
      callOrder.push(`col:${colId}`);
      savedCollectionId$.next(colId);
    });

    await render();

    selectOption(getSelect("defaultItemCollection"), "col-1");
    selectOption(getSelect("defaultItemOwner"), "org-2");
    await render();

    expect(callOrder).toEqual(["org:org-2"]);
    expect(savedOrgId$.value).toBe("org-2");
    expect(savedCollectionId$.value).toBeNull();
  });

  it("gates automatic post-sync cleanup on lastSync$ and encryptedCollections$", async () => {
    orgs$.next([makeOrg("org-1", "Family")]);
    savedOrgId$.next("org-1" as OrganizationId);
    savedCollectionId$.next("col-1" as CollectionId);

    // Transient decryption failure: decrypted length < encrypted length.
    collections$.next([]);
    await render();
    expect(vaultSettingsService.setDefaultItemCollectionId).not.toHaveBeenCalled();

    // Sync complete and collections decrypted, but saved collection no longer exists.
    encryptedCollections$.next([makeEncryptedCollection("col-other", "org-1")]);
    collections$.next([makeCollection("col-other", "Other", "org-1")]);
    await render();
    expect(vaultSettingsService.setDefaultItemCollectionId).toHaveBeenCalledWith(null, userId);
  });
});
