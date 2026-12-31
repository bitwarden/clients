import { SelectionModel } from "@angular/cdk/collections";
import { ScrollingModule } from "@angular/cdk/scrolling";
import { TestBed } from "@angular/core/testing";
import { of } from "rxjs";

import { CollectionView } from "@bitwarden/common/admin-console/models/collections";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { CollectionId, OrganizationId } from "@bitwarden/common/types/guid";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { CipherAuthorizationService } from "@bitwarden/common/vault/services/cipher-authorization.service";
import { RestrictedItemTypesService } from "@bitwarden/common/vault/services/restricted-item-types.service";
import { CipherViewLike } from "@bitwarden/common/vault/utils/cipher-view-like-utils";
import { MenuModule, TableModule } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";
import {
  compareVaultItems,
  VaultBatchBarService,
  VaultCopyButtonsService,
  VaultItem,
} from "@bitwarden/vault";

import { VaultItemsComponent } from "./vault-items.component";
import { VAULT_ROW_LEASE_BADGE } from "./vault-row-lease-badge.token";

describe("VaultItemsComponent", () => {
  let component: VaultItemsComponent<CipherViewLike>;
  let mockSelection: SelectionModel<VaultItem<CipherViewLike>>;

  const cipher1: Partial<CipherView> = {
    id: "cipher-1",
    name: "Cipher 1",
    organizationId: undefined,
  };

  const cipher2: Partial<CipherView> = {
    id: "cipher-2",
    name: "Cipher 2",
    organizationId: undefined,
  };

  beforeEach(async () => {
    mockSelection = new SelectionModel<VaultItem<CipherViewLike>>(
      true,
      [],
      true,
      compareVaultItems,
    );

    await TestBed.configureTestingModule({
      declarations: [VaultItemsComponent],
      imports: [ScrollingModule, TableModule, I18nPipe, MenuModule],
      providers: [
        {
          provide: CipherAuthorizationService,
          useValue: {
            canDeleteCipher$: jest.fn(),
            canRestoreCipher$: jest.fn(),
          },
        },
        {
          provide: RestrictedItemTypesService,
          useValue: {
            restricted$: of([]),
            isCipherRestricted: jest.fn().mockReturnValue(false),
          },
        },
        {
          provide: I18nService,
          useValue: {
            t: (key: string) => key,
          },
        },
        {
          provide: ConfigService,
          useValue: {
            getFeatureFlag$: jest.fn().mockReturnValue(of(false)),
          },
        },
        {
          provide: VaultCopyButtonsService,
          useValue: {
            showQuickCopyActions$: of(false),
          },
        },
        {
          provide: VaultBatchBarService,
          useValue: {
            selection: mockSelection,
            clearSelection: () => mockSelection.clear(),
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(VaultItemsComponent);
    component = fixture.componentInstance;
  });

  describe("optionsColumnWidthClass", () => {
    it("reserves room for the quick copy icons when they are shown", () => {
      expect(component["optionsColumnWidthClass"](true)).toBe("tw-w-48");
    });

    it("reserves room for the combined copy and launch actions", () => {
      expect(component["optionsColumnWidthClass"](false)).toBe("tw-w-32");
    });
  });

  describe("selectable items (editableItems)", () => {
    it("excludes partial (PAM-gated) ciphers so they cannot be selected or bulk-acted", () => {
      const normal = {
        id: "normal",
        organizationId: undefined,
        partial: false,
      } as unknown as CipherViewLike;
      const partial = {
        id: "partial",
        organizationId: undefined,
        partial: true,
      } as unknown as CipherViewLike;

      component.ciphers = [normal, partial];

      const editableCiphers = component["editableItems"].map((item) => item.cipher);
      expect(editableCiphers).toContain(normal);
      expect(editableCiphers).not.toContain(partial);
    });
  });

  describe("showControlledAccess (Controlled access column)", () => {
    class TestLeaseBadge {}

    async function setup(
      provideBadge: boolean,
      pamEnabled = true,
    ): Promise<VaultItemsComponent<CipherViewLike>> {
      TestBed.resetTestingModule();
      await TestBed.configureTestingModule({
        declarations: [VaultItemsComponent],
        imports: [ScrollingModule, TableModule, I18nPipe, MenuModule],
        providers: [
          {
            provide: CipherAuthorizationService,
            useValue: { canDeleteCipher$: jest.fn(), canRestoreCipher$: jest.fn() },
          },
          {
            provide: RestrictedItemTypesService,
            useValue: { restricted$: of([]), isCipherRestricted: jest.fn().mockReturnValue(false) },
          },
          { provide: I18nService, useValue: { t: (key: string) => key } },
          {
            provide: VaultBatchBarService,
            useValue: {
              selection: mockSelection,
              clearSelection: () => mockSelection.clear(),
            },
          },
          {
            provide: ConfigService,
            useValue: {
              getFeatureFlag$: jest.fn((flag: FeatureFlag) =>
                of(flag === FeatureFlag.Pam ? pamEnabled : false),
              ),
            },
          },
          {
            provide: VaultCopyButtonsService,
            useValue: { showQuickCopyActions$: of(false) },
          },
          ...(provideBadge ? [{ provide: VAULT_ROW_LEASE_BADGE, useValue: TestLeaseBadge }] : []),
        ],
      });
      return TestBed.createComponent(VaultItemsComponent).componentInstance;
    }

    const pamOrg = { usePam: true } as Organization;
    const normalOrg = { usePam: false } as Organization;

    it("is hidden when the PAM feature flag is off, even with the badge seam and a PAM-enabled org", async () => {
      const c = await setup(true, false);
      c.allOrganizations = [pamOrg];
      expect(c.showControlledAccess).toBe(false);
    });

    it("is hidden when no host provides the badge seam, even with a PAM-enabled org", async () => {
      const c = await setup(false);
      c.allOrganizations = [pamOrg];
      expect(c.showControlledAccess).toBe(false);
    });

    it("is hidden when the badge seam is present but no org has PAM enabled", async () => {
      const c = await setup(true);
      c.allOrganizations = [normalOrg];
      expect(c.showControlledAccess).toBe(false);
    });

    it("is shown when the flag is on, the badge seam is present, and a PAM-enabled org is in view", async () => {
      const c = await setup(true);
      c.allOrganizations = [normalOrg, pamOrg];
      expect(c.showControlledAccess).toBe(true);
    });
  });

  describe("sortByPermissions", () => {
    const orgId = "org-1" as OrganizationId;

    function collection(id: string, access: Partial<CollectionView>): CollectionView {
      return Object.assign(
        new CollectionView({ id: id as CollectionId, organizationId: orgId, name: id }),
        {
          assigned: true,
          manage: false,
          readOnly: false,
          hidePasswords: false,
          ...access,
        },
      );
    }

    function orgCipher(name: string, collectionIds: string[]): CipherViewLike {
      return {
        id: name,
        name,
        organizationId: orgId,
        collectionIds,
        edit: true,
      } as unknown as CipherViewLike;
    }

    /** Names of the cipher rows as the table renders them with the default permission sort. */
    function sortedNames(direction: "asc" | "desc" = "desc"): string[] {
      const modifier = direction === "asc" ? 1 : -1;
      return [...component["dataSource"].data]
        .sort((a, b) => component["sortByPermissions"](a, b, direction) * modifier)
        .map((item) => item.cipher?.name ?? "");
    }

    const manage = collection("manage", { manage: true });
    const edit = collection("edit", {});
    const editExceptPass = collection("editExceptPass", { hidePasswords: true });
    const view = collection("view", { readOnly: true });
    const viewExceptPass = collection("viewExceptPass", { readOnly: true, hidePasswords: true });
    const notAssigned = collection("notAssigned", { manage: true, assigned: false });

    it("orders ciphers by the permission of their collection, highest first", () => {
      component.allCollections = [viewExceptPass, edit, notAssigned, manage, view, editExceptPass];
      component.ciphers = [
        orgCipher("in viewExceptPass", ["viewExceptPass"]),
        orgCipher("in notAssigned", ["notAssigned"]),
        orgCipher("in edit", ["edit"]),
        orgCipher("in view", ["view"]),
        orgCipher("in manage", ["manage"]),
        orgCipher("in editExceptPass", ["editExceptPass"]),
      ];

      expect(sortedNames("desc")).toEqual([
        "in manage",
        "in edit",
        "in editExceptPass",
        "in view",
        "in viewExceptPass",
        "in notAssigned",
      ]);
    });

    it("uses the highest permission when a cipher is in several collections", () => {
      component.allCollections = [view, viewExceptPass, edit, manage];
      component.ciphers = [
        orgCipher("view + viewExceptPass", ["viewExceptPass", "view"]),
        orgCipher("view + manage", ["view", "manage"]),
        orgCipher("edit + view", ["edit", "view"]),
      ];

      expect(sortedNames("desc")).toEqual([
        "view + manage",
        "edit + view",
        "view + viewExceptPass",
      ]);
    });

    it("ignores collections the user is not assigned to and collections it does not know", () => {
      component.allCollections = [notAssigned, view];
      component.ciphers = [
        orgCipher("no access", ["notAssigned", "unknown"]),
        orgCipher("view", ["notAssigned", "view"]),
      ];

      expect(sortedNames("desc")).toEqual(["view", "no access"]);
    });

    it("treats personal items and items without a collection as manageable", () => {
      component.allCollections = [edit];
      component.ciphers = [
        orgCipher("edit", ["edit"]),
        { ...orgCipher("personal", ["edit"]), organizationId: undefined } as CipherViewLike,
        orgCipher("unassigned", []),
      ];

      expect(sortedNames("desc")).toEqual(["unassigned", "personal", "edit"]);
    });

    it("falls back to the name when permissions are equal", () => {
      component.allCollections = [edit];
      component.ciphers = [
        orgCipher("b", ["edit"]),
        orgCipher("c", ["edit"]),
        orgCipher("a", ["edit"]),
      ];

      expect(sortedNames("asc")).toEqual(["a", "b", "c"]);
      expect(sortedNames("desc")).toEqual(["c", "b", "a"]);
    });

    it("follows a new allCollections value", () => {
      component.ciphers = [orgCipher("a", ["a"]), orgCipher("b", ["b"])];

      component.allCollections = [collection("a", { manage: true }), collection("b", {})];
      expect(sortedNames("desc")).toEqual(["a", "b"]);

      component.allCollections = [collection("a", {}), collection("b", { manage: true })];
      expect(sortedNames("desc")).toEqual(["b", "a"]);

      component.allCollections = undefined as unknown as CollectionView[];
      expect(sortedNames("desc")).toEqual(["b", "a"]); // no access to either: by name
    });

    it("does not go through allCollections for every comparison", () => {
      let reads = 0;
      const counted = Array.from({ length: 50 }, (_, i) => {
        const c = collection(`col-${i}`, { manage: i % 2 === 0 });
        Object.defineProperty(c, "assigned", {
          get: () => {
            reads++;
            return true;
          },
        });
        return c;
      });
      component.allCollections = counted;
      component.ciphers = Array.from({ length: 200 }, (_, i) =>
        orgCipher(`cipher ${i}`, [`col-${i % 50}`]),
      );
      reads = 0;

      sortedNames("desc");

      expect(reads).toBe(0);
    });
  });

  describe("isAllSelected", () => {
    const selectionLimit = 500;

    function setCiphers(count: number) {
      component.ciphers = Array.from(
        { length: count },
        (_, i) =>
          ({
            id: `cipher-${i}`,
            // zero-padded so that name order is the index order
            name: `cipher ${String(i).padStart(4, "0")}`,
            organizationId: undefined,
          }) as unknown as CipherViewLike,
      );
    }

    function sortByName(direction: "asc" | "desc") {
      const fn = jest.fn(component["sortByName"]);
      component["dataSource"].sort = { column: "name", direction, fn };
      return fn;
    }

    it("is false while only some of the rows are selected", () => {
      setCiphers(3);
      mockSelection.select(component["dataSource"].data[1]);

      expect(component.isAllSelected).toBe(false);
    });

    it("is true once every row is selected", () => {
      setCiphers(3);
      mockSelection.select(...component["dataSource"].data);

      expect(component.isAllSelected).toBe(true);
    });

    it("is true when the rows toggleAll selects are selected, in the table's sort order", () => {
      setCiphers(selectionLimit + 100);
      sortByName("desc");

      component["toggleAll"]();

      // descending by name: the last 500 ciphers
      const selectedIds = mockSelection.selected.map((item) => item.cipher?.id);
      expect(selectedIds).toHaveLength(selectionLimit);
      expect(selectedIds).toContain(`cipher-${selectionLimit + 99}`);
      expect(selectedIds).not.toContain("cipher-99");
      expect(component.isAllSelected).toBe(true);
    });

    it("is false when as many rows are selected, but not the ones toggleAll selects", () => {
      setCiphers(selectionLimit + 100);
      sortByName("desc");

      // the first 500 in data order, which are not the first 500 in sort order
      mockSelection.select(...component["dataSource"].data.slice(0, selectionLimit));

      expect(component.isAllSelected).toBe(false);
    });

    it.each([3, selectionLimit + 100])(
      "does not sort %i rows to see that a single selected row is not all of them",
      (count) => {
        setCiphers(count);
        const sortFn = sortByName("asc");
        mockSelection.select(component["dataSource"].data[0]);

        expect(component.isAllSelected).toBe(false);
        expect(sortFn).not.toHaveBeenCalled();
      },
    );
  });

  describe("selection identity", () => {
    it("keeps checkmarks after ciphers input is re-set with new object references", () => {
      const mockCipher = cipher1 as CipherView;
      component.ciphers = [mockCipher];
      component["selection"].select(component.dataSource.data[0]);

      component.ciphers = [mockCipher];

      expect(component["selection"].isSelected(component.dataSource.data[0])).toBe(true);
    });
  });

  describe("clearSelection", () => {
    it("clears the selection", () => {
      const items: VaultItem<CipherView>[] = [
        { cipher: cipher1 as CipherView },
        { cipher: cipher2 as CipherView },
      ];

      component["selection"].select(...items);
      expect(component["selection"].selected.length).toBeGreaterThan(0);

      component.clearSelection();

      expect(component["selection"].selected.length).toBe(0);
    });
  });
});
