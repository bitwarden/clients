import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of, throwError } from "rxjs";

import { CollectionAdminService } from "@bitwarden/admin-console/common";
import { AccessRuleSdkService, GatingGapView, GovernanceSdkService } from "@bitwarden/bit-pam";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { OrganizationUserType } from "@bitwarden/common/admin-console/enums";
import { PermissionsApi } from "@bitwarden/common/admin-console/models/api/permissions.api";
import { CollectionAdminView } from "@bitwarden/common/admin-console/models/collections/collection-admin.view";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { OrganizationId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";

import {
  AccessNameResolverService,
  ResolvedNames,
  emptyResolvedNames,
} from "../access-requests/access-name-resolver.service";

import { CoverageService } from "./coverage.service";

const ORG_ID = "org-1" as OrganizationId;

const cipher = (id: string, name: string): CipherView => {
  const view = new CipherView();
  view.id = id;
  view.name = name;
  return view;
};

const GAPS = [
  {
    cipherId: "c-synced",
    gatedCollectionIds: ["f-member"],
    ungatedCollectionIds: ["f-admin-only"],
    gatingRuleIds: ["r-1"],
  },
  {
    cipherId: "c-admin-only",
    gatedCollectionIds: ["f-member"],
    ungatedCollectionIds: ["f-nowhere"],
    gatingRuleIds: ["r-1"],
  },
] as unknown as GatingGapView[];

describe("CoverageService", () => {
  let data: MockProxy<GovernanceSdkService>;
  let accessRules: MockProxy<AccessRuleSdkService>;
  let resolver: MockProxy<AccessNameResolverService>;
  let cipherService: MockProxy<CipherService>;
  let collectionAdminService: MockProxy<CollectionAdminService>;
  let organization: { id: string; canEditAllCiphers: boolean; canViewAllCollections: boolean };

  const synced = (): ResolvedNames => ({
    ...emptyResolvedNames(),
    cipherById: new Map([["c-synced", cipher("c-synced", "Synced item")]]),
    collectionNameById: new Map([["f-member", "Member folder"]]),
  });

  const service = () => {
    TestBed.configureTestingModule({
      providers: [
        CoverageService,
        { provide: GovernanceSdkService, useValue: data },
        { provide: AccessRuleSdkService, useValue: accessRules },
        { provide: AccessNameResolverService, useValue: resolver },
        {
          provide: AccountService,
          useValue: { activeAccount$: new BehaviorSubject({ id: "user-1" }) },
        },
        {
          provide: OrganizationService,
          useValue: { organizations$: () => of([organization]) },
        },
        { provide: CipherService, useValue: cipherService },
        { provide: CollectionAdminService, useValue: collectionAdminService },
      ],
    });
    return TestBed.inject(CoverageService);
  };

  beforeEach(() => {
    data = mock<GovernanceSdkService>();
    data.listGatingGaps.mockResolvedValue(GAPS);
    accessRules = mock<AccessRuleSdkService>();
    resolver = mock<AccessNameResolverService>();
    resolver.resolveNames.mockResolvedValue(synced());
    cipherService = mock<CipherService>();
    cipherService.getAllFromApiForOrganization.mockResolvedValue([
      cipher("c-admin-only", "Admin-only item"),
    ]);
    collectionAdminService = mock<CollectionAdminService>();
    collectionAdminService.collectionAdminViews$.mockReturnValue(
      of([
        { id: "f-member", name: "Member folder (admin copy)" },
        { id: "f-admin-only", name: "Admin-only folder" },
      ] as CollectionAdminView[]),
    );
    organization = { id: ORG_ID, canEditAllCiphers: true, canViewAllCollections: true };
  });

  it("returns no rows, and resolves nothing, when there are no gaps", async () => {
    data.listGatingGaps.mockResolvedValue([]);

    await expect(service().loadGaps(ORG_ID)).resolves.toEqual([]);
    expect(resolver.resolveNames).not.toHaveBeenCalled();
  });

  it("names rows from sync first, then from the organization-wide reads for an admin", async () => {
    const rows = await service().loadGaps(ORG_ID);

    expect(data.listGatingGaps).toHaveBeenCalledWith(ORG_ID);
    expect(rows.map((row) => row.cipherName)).toEqual(["Synced item", "Admin-only item"]);
    expect(rows[0].cipher?.id).toBe("c-synced");
    expect(rows[0].gatedFolders).toEqual([{ id: "f-member", name: "Member folder" }]);
    expect(rows[0].ungatedFolders).toEqual([{ id: "f-admin-only", name: "Admin-only folder" }]);
    expect(rows[1].ungatedFolders).toEqual([{ id: "f-nowhere", name: null }]);
  });

  it("keeps only synced names for a viewer who cannot read the whole organization", async () => {
    organization.canEditAllCiphers = false;
    organization.canViewAllCollections = false;

    const rows = await service().loadGaps(ORG_ID);

    expect(cipherService.getAllFromApiForOrganization).not.toHaveBeenCalled();
    expect(collectionAdminService.collectionAdminViews$).not.toHaveBeenCalled();
    expect(rows.map((row) => row.cipherName)).toEqual(["Synced item", null]);
    expect(rows[0].ungatedFolders).toEqual([{ id: "f-admin-only", name: null }]);
  });

  it("skips the organization-wide reads when sync names everything", async () => {
    data.listGatingGaps.mockResolvedValue([GAPS[0]]);
    resolver.resolveNames.mockResolvedValue({
      ...synced(),
      collectionNameById: new Map([
        ["f-member", "Member folder"],
        ["f-admin-only", "Synced too"],
      ]),
    });

    await service().loadGaps(ORG_ID);

    expect(cipherService.getAllFromApiForOrganization).not.toHaveBeenCalled();
    expect(collectionAdminService.collectionAdminViews$).not.toHaveBeenCalled();
  });

  it("still loads the rows, unnamed, when every name lookup fails", async () => {
    resolver.resolveNames.mockRejectedValue(new Error("decrypt failed"));
    cipherService.getAllFromApiForOrganization.mockRejectedValue(new Error("forbidden"));
    collectionAdminService.collectionAdminViews$.mockReturnValue(
      throwError(() => new Error("forbidden")),
    );

    const rows = await service().loadGaps(ORG_ID);

    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.cipherName == null)).toBe(true);
  });

  describe("canEdit", () => {
    const syncedWith = (edit: boolean, partial: boolean) => {
      const view = cipher("c-synced", "Synced item");
      view.edit = edit;
      view.partial = partial;
      resolver.resolveNames.mockResolvedValue({
        ...synced(),
        cipherById: new Map([["c-synced", view]]),
      });
    };

    it("is true for every named item when the viewer can edit all items", async () => {
      syncedWith(false, false);

      const rows = await service().loadGaps(ORG_ID);

      expect(rows.map((row) => row.canEdit)).toEqual([true, true]);
    });

    it("follows the viewer's own copy when they cannot edit all items", async () => {
      organization.canEditAllCiphers = false;
      syncedWith(true, false);

      const rows = await service().loadGaps(ORG_ID);

      expect(rows.map((row) => row.canEdit)).toEqual([true, false]);
    });

    it("is false for a gated item's restricted copy", async () => {
      organization.canEditAllCiphers = false;
      syncedWith(true, true);

      const rows = await service().loadGaps(ORG_ID);

      expect(rows[0].canEdit).toBe(false);
    });

    it("is false for an item the viewer cannot name", async () => {
      organization.canEditAllCiphers = false;
      organization.canViewAllCollections = false;

      const rows = await service().loadGaps(ORG_ID);

      expect(rows[1]).toMatchObject({ cipherName: null, canEdit: false });
    });
  });

  describe("hasAccessRules", () => {
    it("is true when the organization has any rule", async () => {
      accessRules.listAccessRules.mockResolvedValue([{}] as never);

      await expect(service().hasAccessRules(ORG_ID)).resolves.toBe(true);
      expect(accessRules.listAccessRules).toHaveBeenCalledWith(ORG_ID);
    });

    it("is false when it has none", async () => {
      accessRules.listAccessRules.mockResolvedValue([]);

      await expect(service().hasAccessRules(ORG_ID)).resolves.toBe(false);
    });
  });

  it("fails when the gaps themselves cannot be read", async () => {
    data.listGatingGaps.mockRejectedValue(new Error("server down"));

    await expect(service().loadGaps(ORG_ID)).rejects.toThrow("server down");
  });
});

/**
 * Who sees which name. Built on real `Organization` objects, so the permission getters the service
 * reads come from each role, as they do in production.
 */
describe("CoverageService names by role and access", () => {
  const MATRIX_GAPS = [
    {
      cipherId: "c-member",
      gatedCollectionIds: ["f-member"],
      ungatedCollectionIds: ["f-non-member"],
      gatingRuleIds: ["r-1"],
    },
    {
      cipherId: "c-non-member",
      gatedCollectionIds: ["f-member"],
      ungatedCollectionIds: ["f-deleted"],
      gatingRuleIds: ["r-1"],
    },
    {
      cipherId: "c-deleted",
      gatedCollectionIds: ["f-deleted"],
      ungatedCollectionIds: ["f-member"],
      gatingRuleIds: ["r-1"],
    },
  ] as unknown as GatingGapView[];

  type Viewer = {
    type: OrganizationUserType;
    permissions?: Partial<
      Pick<PermissionsApi, "accessReports" | "editAnyCollection" | "deleteAnyCollection">
    >;
    manageAll?: boolean;
  };

  const organizationFor = (viewer: Viewer): Organization => {
    const permissions = Object.assign(new PermissionsApi(), viewer.permissions);
    // Only the fields the permission getters read; the getters themselves are the real ones.
    return Object.assign(Object.create(Organization.prototype), {
      id: ORG_ID,
      type: viewer.type,
      permissions,
      usePam: true,
      allowAdminAccessToAllCollectionItems: viewer.manageAll ?? false,
      isProviderUser: false,
    });
  };

  const loadAs = async (viewer: Viewer) => {
    const organization = organizationFor(viewer);
    const data = mock<GovernanceSdkService>();
    data.listGatingGaps.mockResolvedValue(MATRIX_GAPS);
    const accessRules = mock<AccessRuleSdkService>();
    const resolver = mock<AccessNameResolverService>();
    // Sync holds only what the viewer is a member of.
    resolver.resolveNames.mockResolvedValue({
      ...emptyResolvedNames(),
      cipherById: new Map([["c-member", cipher("c-member", "Member item")]]),
      collectionNameById: new Map([["f-member", "Member folder"]]),
    });
    const cipherService = mock<CipherService>();
    cipherService.getAllFromApiForOrganization.mockResolvedValue([
      cipher("c-member", "Member item"),
      cipher("c-non-member", "Non-member item"),
    ]);
    const collectionAdminService = mock<CollectionAdminService>();
    collectionAdminService.collectionAdminViews$.mockReturnValue(
      of([
        { id: "f-member", name: "Member folder" },
        { id: "f-non-member", name: "Non-member folder" },
      ] as CollectionAdminView[]),
    );

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        CoverageService,
        { provide: GovernanceSdkService, useValue: data },
        { provide: AccessRuleSdkService, useValue: accessRules },
        { provide: AccessNameResolverService, useValue: resolver },
        {
          provide: AccountService,
          useValue: { activeAccount$: new BehaviorSubject({ id: "user-1" }) },
        },
        { provide: OrganizationService, useValue: { organizations$: () => of([organization]) } },
        { provide: CipherService, useValue: cipherService },
        { provide: CollectionAdminService, useValue: collectionAdminService },
      ],
    });
    const rows = await TestBed.inject(CoverageService).loadGaps(ORG_ID);
    const folders = new Map(
      rows
        .flatMap((row) => [...row.gatedFolders, ...row.ungatedFolders])
        .map((f) => [f.id, f.name]),
    );
    return {
      canOpenPage: organization.canAccessCoverage,
      items: Object.fromEntries(rows.map((row) => [row.cipherId, row.cipherName])),
      folders: Object.fromEntries(folders),
    };
  };

  const ALL_ITEMS: Record<string, string | null> = {
    "c-member": "Member item",
    "c-non-member": "Non-member item",
    "c-deleted": null,
  };
  const MEMBER_ITEMS: Record<string, string | null> = {
    "c-member": "Member item",
    "c-non-member": null,
    "c-deleted": null,
  };
  const ALL_FOLDERS: Record<string, string | null> = {
    "f-member": "Member folder",
    "f-non-member": "Non-member folder",
    "f-deleted": null,
  };
  const MEMBER_FOLDERS: Record<string, string | null> = {
    "f-member": "Member folder",
    "f-non-member": null,
    "f-deleted": null,
  };

  it.each([
    [
      "an Owner, manage all on",
      { type: OrganizationUserType.Owner, manageAll: true },
      ALL_ITEMS,
      ALL_FOLDERS,
    ],
    ["an Owner, manage all off", { type: OrganizationUserType.Owner }, MEMBER_ITEMS, ALL_FOLDERS],
    [
      "an Admin, manage all on",
      { type: OrganizationUserType.Admin, manageAll: true },
      ALL_ITEMS,
      ALL_FOLDERS,
    ],
    ["an Admin, manage all off", { type: OrganizationUserType.Admin }, MEMBER_ITEMS, ALL_FOLDERS],
    [
      "a Custom member with Access Reports only",
      { type: OrganizationUserType.Custom, permissions: { accessReports: true } },
      MEMBER_ITEMS,
      MEMBER_FOLDERS,
    ],
    [
      "a Custom member with Access Reports and Edit any collection",
      {
        type: OrganizationUserType.Custom,
        permissions: { accessReports: true, editAnyCollection: true },
      },
      ALL_ITEMS,
      ALL_FOLDERS,
    ],
    [
      "a Custom member with Access Reports and Delete any collection",
      {
        type: OrganizationUserType.Custom,
        permissions: { accessReports: true, deleteAnyCollection: true },
      },
      MEMBER_ITEMS,
      ALL_FOLDERS,
    ],
  ] as const)("names what %s can read", async (_name, viewer, items, folders) => {
    const result = await loadAs(viewer);

    expect(result.canOpenPage).toBe(true);
    expect(result.items).toEqual(items);
    expect(result.folders).toEqual(folders);
  });

  it("a Custom member without Access Reports cannot open the page", async () => {
    const organization = organizationFor({
      type: OrganizationUserType.Custom,
      permissions: { editAnyCollection: true },
    });

    expect(organization.canAccessCoverage).toBe(false);
  });
});
