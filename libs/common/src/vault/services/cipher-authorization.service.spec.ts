import { mock } from "jest-mock-extended";
import { BehaviorSubject, Observable, firstValueFrom, of } from "rxjs";

// This import has been flagged as unallowed for this class. It may be involved in a circular dependency loop.
// eslint-disable-next-line no-restricted-imports
import { CollectionService } from "@bitwarden/admin-console/common";

import { FakeAccountService, mockAccountServiceWith } from "../../../spec";
import { OrganizationService } from "../../admin-console/abstractions/organization/organization.service.abstraction";
import { CollectionView } from "../../admin-console/models/collections";
import { Organization } from "../../admin-console/models/domain/organization";
import { Utils } from "../../platform/misc/utils";
import { CipherId, UserId } from "../../types/guid";
import { RevealedCipherService } from "../abstractions/revealed-cipher.service";
import { CipherPermissionsApi } from "../models/api/cipher-permissions.api";
import { CipherView } from "../models/view/cipher.view";

import {
  CipherAuthorizationService,
  DefaultCipherAuthorizationService,
} from "./cipher-authorization.service";

describe("CipherAuthorizationService", () => {
  let cipherAuthorizationService: CipherAuthorizationService;

  const mockCollectionService = mock<CollectionService>();
  const mockOrganizationService = mock<OrganizationService>();
  const mockUserId = Utils.newGuid() as UserId;
  let mockAccountService: FakeAccountService;
  let revealed$: BehaviorSubject<ReadonlyMap<CipherId, CipherView>>;
  const mockRevealedCipherService = mock<RevealedCipherService>();

  // Mock factories
  const createMockCipher = (
    organizationId: string | null,
    collectionIds: string[],
    edit: boolean = true,
    permissions: CipherPermissionsApi = new CipherPermissionsApi(),
  ) => ({
    organizationId,
    collectionIds,
    edit,
    permissions,
  });

  const createMockCollection = (id: string, manage: boolean) => ({
    id,
    manage,
  });

  const createMockOrganization = ({
    allowAdminAccessToAllCollectionItems = false,
    canEditAllCiphers = false,
    canEditUnassignedCiphers = false,
    isAdmin = false,
    editAnyCollection = false,
  } = {}) => ({
    id: "org1",
    allowAdminAccessToAllCollectionItems,
    canEditAllCiphers,
    canEditUnassignedCiphers,
    isAdmin,
    permissions: {
      editAnyCollection,
    },
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockAccountService = mockAccountServiceWith(mockUserId);
    revealed$ = new BehaviorSubject<ReadonlyMap<CipherId, CipherView>>(new Map());
    mockRevealedCipherService.revealed$.mockReturnValue(revealed$);
    cipherAuthorizationService = new DefaultCipherAuthorizationService(
      mockCollectionService,
      mockOrganizationService,
      mockAccountService,
      mockRevealedCipherService,
    );
  });

  describe("canRestoreCipher$", () => {
    it("should return true if isAdminConsoleAction and cipher is unassigned", (done) => {
      const cipher = createMockCipher("org1", []) as CipherView;
      const organization = createMockOrganization({ canEditUnassignedCiphers: true });
      mockOrganizationService.organizations$.mockReturnValue(
        of([organization]) as Observable<Organization[]>,
      );

      cipherAuthorizationService.canRestoreCipher$(cipher, true).subscribe((result) => {
        expect(result).toBe(true);
        done();
      });
    });

    it("should return true if isAdminConsoleAction and user can edit all ciphers in the org", (done) => {
      const cipher = createMockCipher("org1", ["col1"]) as CipherView;
      const organization = createMockOrganization({ canEditAllCiphers: true });
      mockOrganizationService.organizations$.mockReturnValue(
        of([organization]) as Observable<Organization[]>,
      );

      cipherAuthorizationService.canRestoreCipher$(cipher, true).subscribe((result) => {
        expect(result).toBe(true);
        expect(mockOrganizationService.organizations$).toHaveBeenCalledWith(mockUserId);
        done();
      });
    });

    it("should return false if isAdminConsoleAction is true but user does not have permission to edit unassigned ciphers", (done) => {
      const cipher = createMockCipher("org1", []) as CipherView;
      const organization = createMockOrganization({ canEditUnassignedCiphers: false });
      mockOrganizationService.organizations$.mockReturnValue(of([organization] as Organization[]));

      cipherAuthorizationService.canRestoreCipher$(cipher, true).subscribe((result) => {
        expect(result).toBe(false);
        done();
      });
    });

    it("should return false if cipher.permission.restore is false and is not an admin action", (done) => {
      const cipher = createMockCipher("org1", [], true, {
        restore: false,
      } as CipherPermissionsApi) as CipherView;
      const organization = createMockOrganization();
      mockOrganizationService.organizations$.mockReturnValue(of([organization] as Organization[]));

      cipherAuthorizationService.canRestoreCipher$(cipher, false).subscribe((result) => {
        expect(result).toBe(false);
        expect(mockCollectionService.decryptedCollections$).not.toHaveBeenCalled();
        done();
      });
    });

    it("should return true if cipher.permission.restore is true and is not an admin action", (done) => {
      const cipher = createMockCipher("org1", [], true, {
        restore: true,
      } as CipherPermissionsApi) as CipherView;
      const organization = createMockOrganization();
      mockOrganizationService.organizations$.mockReturnValue(of([organization] as Organization[]));

      cipherAuthorizationService.canRestoreCipher$(cipher, false).subscribe((result) => {
        expect(result).toBe(true);
        expect(mockCollectionService.decryptedCollections$).not.toHaveBeenCalled();
        done();
      });
    });
  });

  describe("canDeleteCipher$", () => {
    it("should return true if isAdminConsoleAction is true and cipher is unassigned", (done) => {
      const cipher = createMockCipher("org1", []) as CipherView;
      const organization = createMockOrganization({ canEditUnassignedCiphers: true });
      mockOrganizationService.organizations$.mockReturnValue(
        of([organization]) as Observable<Organization[]>,
      );

      cipherAuthorizationService.canDeleteCipher$(cipher, true).subscribe((result) => {
        expect(result).toBe(true);
        done();
      });
    });

    it("should return true if isAdminConsoleAction is true and user can edit all ciphers in the org", (done) => {
      const cipher = createMockCipher("org1", ["col1"]) as CipherView;
      const organization = createMockOrganization({ canEditAllCiphers: true });
      mockOrganizationService.organizations$.mockReturnValue(
        of([organization]) as Observable<Organization[]>,
      );

      cipherAuthorizationService.canDeleteCipher$(cipher, true).subscribe((result) => {
        expect(result).toBe(true);
        expect(mockOrganizationService.organizations$).toHaveBeenCalledWith(mockUserId);
        done();
      });
    });

    it("should return false if isAdminConsoleAction is true but user does not have permission to edit unassigned ciphers", (done) => {
      const cipher = createMockCipher("org1", []) as CipherView;
      const organization = createMockOrganization({ canEditUnassignedCiphers: false });
      mockOrganizationService.organizations$.mockReturnValue(of([organization] as Organization[]));

      cipherAuthorizationService.canDeleteCipher$(cipher, true).subscribe((result) => {
        expect(result).toBe(false);
        done();
      });
    });

    it("should return true when cipher.permissions.delete is true", (done) => {
      const cipher = createMockCipher("org1", [], true, {
        delete: true,
      } as CipherPermissionsApi) as CipherView;
      const organization = createMockOrganization();
      mockOrganizationService.organizations$.mockReturnValue(of([organization] as Organization[]));

      cipherAuthorizationService.canDeleteCipher$(cipher, false).subscribe((result) => {
        expect(result).toBe(true);
        done();
      });
    });

    it("should return false when cipher.permissions.delete is false", (done) => {
      const cipher = createMockCipher("org1", []) as CipherView;
      const organization = createMockOrganization();
      mockOrganizationService.organizations$.mockReturnValue(of([organization] as Organization[]));

      cipherAuthorizationService.canDeleteCipher$(cipher, false).subscribe((result) => {
        expect(result).toBe(false);
        expect(mockCollectionService.decryptedCollections$).not.toHaveBeenCalled();
        done();
      });
    });
  });

  describe("canEditCipher$", () => {
    it("should return true if isAdminConsoleAction is true and cipher is unassigned", (done) => {
      const cipher = createMockCipher("org1", []) as CipherView;
      const organization = createMockOrganization({ canEditUnassignedCiphers: true });
      mockOrganizationService.organizations$.mockReturnValue(
        of([organization]) as Observable<Organization[]>,
      );

      cipherAuthorizationService.canEditCipher$(cipher, true).subscribe((result) => {
        expect(result).toBe(true);
        done();
      });
    });

    it("should return true if isAdminConsoleAction is true and user can edit all ciphers in the org", (done) => {
      const cipher = createMockCipher("org1", ["col1"]) as CipherView;
      const organization = createMockOrganization({ canEditAllCiphers: true });
      mockOrganizationService.organizations$.mockReturnValue(
        of([organization]) as Observable<Organization[]>,
      );

      cipherAuthorizationService.canEditCipher$(cipher, true).subscribe((result) => {
        expect(result).toBe(true);
        expect(mockOrganizationService.organizations$).toHaveBeenCalledWith(mockUserId);
        done();
      });
    });

    it("should return false if isAdminConsoleAction is true but user does not have permission to edit unassigned ciphers", (done) => {
      const cipher = createMockCipher("org1", []) as CipherView;
      const organization = createMockOrganization({ canEditUnassignedCiphers: false });
      mockOrganizationService.organizations$.mockReturnValue(of([organization] as Organization[]));

      cipherAuthorizationService.canEditCipher$(cipher, true).subscribe((result) => {
        expect(result).toBe(false);
        done();
      });
    });

    it("should return true if cipher.edit is true and is not an admin action", (done) => {
      const cipher = createMockCipher("org1", [], true) as CipherView;
      const organization = createMockOrganization();
      mockOrganizationService.organizations$.mockReturnValue(of([organization] as Organization[]));

      cipherAuthorizationService.canEditCipher$(cipher, false).subscribe((result) => {
        expect(result).toBe(true);
        expect(mockCollectionService.decryptedCollections$).not.toHaveBeenCalled();
        done();
      });
    });

    it("should return false if cipher.edit is false and is not an admin action", (done) => {
      const cipher = createMockCipher("org1", [], false) as CipherView;
      const organization = createMockOrganization();
      mockOrganizationService.organizations$.mockReturnValue(of([organization] as Organization[]));

      cipherAuthorizationService.canEditCipher$(cipher, false).subscribe((result) => {
        expect(result).toBe(false);
        expect(mockCollectionService.decryptedCollections$).not.toHaveBeenCalled();
        done();
      });
    });
  });

  describe("personal ciphers in the Admin Console", () => {
    const permissions = { delete: true, restore: true } as CipherPermissionsApi;

    beforeEach(() => {
      mockOrganizationService.organizations$.mockReturnValue(
        of([createMockOrganization()]) as Observable<Organization[]>,
      );
    });

    it("uses the cipher's own permissions rather than the unassigned-cipher rule", async () => {
      const cipher = createMockCipher(null, [], true, permissions) as CipherView;

      expect(await firstValueFrom(cipherAuthorizationService.canEditCipher$(cipher, true))).toBe(
        true,
      );
      expect(await firstValueFrom(cipherAuthorizationService.canDeleteCipher$(cipher, true))).toBe(
        true,
      );
      expect(await firstValueFrom(cipherAuthorizationService.canRestoreCipher$(cipher, true))).toBe(
        true,
      );
    });

    it("denies what the cipher's own permissions deny", async () => {
      const cipher = createMockCipher(null, [], false, new CipherPermissionsApi()) as CipherView;

      expect(await firstValueFrom(cipherAuthorizationService.canEditCipher$(cipher, true))).toBe(
        false,
      );
      expect(await firstValueFrom(cipherAuthorizationService.canDeleteCipher$(cipher, true))).toBe(
        false,
      );
    });
  });

  describe("canCloneCipher$", () => {
    it("should return true if cipher has no organizationId", async () => {
      const cipher = createMockCipher(null, []) as CipherView;

      const result = await firstValueFrom(cipherAuthorizationService.canCloneCipher$(cipher));
      expect(result).toBe(true);
    });

    describe("isAdminConsoleAction is true", () => {
      it("should return true for admin users", async () => {
        const cipher = createMockCipher("org1", []) as CipherView;
        const organization = createMockOrganization({ isAdmin: true });
        mockOrganizationService.organizations$.mockReturnValue(
          of([organization] as Organization[]),
        );

        const result = await firstValueFrom(
          cipherAuthorizationService.canCloneCipher$(cipher, true),
        );
        expect(result).toBe(true);
      });

      it("should return true for custom user with canEditAnyCollection", async () => {
        const cipher = createMockCipher("org1", []) as CipherView;
        const organization = createMockOrganization({ editAnyCollection: true });
        mockOrganizationService.organizations$.mockReturnValue(
          of([organization] as Organization[]),
        );

        const result = await firstValueFrom(
          cipherAuthorizationService.canCloneCipher$(cipher, true),
        );
        expect(result).toBe(true);
      });
    });

    describe("isAdminConsoleAction is false", () => {
      it("should return true if at least one cipher collection has manage permission", async () => {
        const cipher = createMockCipher("org1", ["col1", "col2"]) as CipherView;
        const organization = createMockOrganization();
        mockOrganizationService.organizations$.mockReturnValue(
          of([organization] as Organization[]),
        );

        const allCollections = [
          createMockCollection("col1", true),
          createMockCollection("col2", false),
        ];
        mockCollectionService.decryptedCollections$.mockReturnValue(
          of(allCollections as CollectionView[]),
        );

        const result = await firstValueFrom(cipherAuthorizationService.canCloneCipher$(cipher));
        expect(result).toBe(true);
      });

      it("should return false if no collection has manage permission", async () => {
        const cipher = createMockCipher("org1", ["col1", "col2"]) as CipherView;
        const organization = createMockOrganization();
        mockOrganizationService.organizations$.mockReturnValue(
          of([organization] as Organization[]),
        );

        const allCollections = [
          createMockCollection("col1", false),
          createMockCollection("col2", false),
        ];
        mockCollectionService.decryptedCollections$.mockReturnValue(
          of(allCollections as CollectionView[]),
        );

        const result = await firstValueFrom(cipherAuthorizationService.canCloneCipher$(cipher));
        expect(result).toBe(false);
      });
    });
  });

  describe("restricted ciphers", () => {
    const createRestrictedCipher = () => {
      const permissions = new CipherPermissionsApi();
      permissions.delete = true;
      permissions.restore = true;
      return {
        ...createMockCipher("org1", ["col1"], true, permissions),
        partial: true,
      } as CipherView;
    };

    beforeEach(() => {
      const organization = createMockOrganization({
        canEditAllCiphers: true,
        canEditUnassignedCiphers: true,
        isAdmin: true,
        editAnyCollection: true,
      });
      mockOrganizationService.organizations$.mockReturnValue(
        of([organization]) as Observable<Organization[]>,
      );
      mockCollectionService.decryptedCollections$.mockReturnValue(
        of([createMockCollection("col1", true)] as CollectionView[]),
      );
    });

    it.each([false, true])(
      "returns false for edit, delete, restore and clone (isAdminConsoleAction: %s)",
      async (isAdminConsoleAction) => {
        const cipher = createRestrictedCipher();

        await expect(
          firstValueFrom(cipherAuthorizationService.canEditCipher$(cipher, isAdminConsoleAction)),
        ).resolves.toBe(false);
        await expect(
          firstValueFrom(cipherAuthorizationService.canDeleteCipher$(cipher, isAdminConsoleAction)),
        ).resolves.toBe(false);
        await expect(
          firstValueFrom(
            cipherAuthorizationService.canRestoreCipher$(cipher, isAdminConsoleAction),
          ),
        ).resolves.toBe(false);
        await expect(
          firstValueFrom(cipherAuthorizationService.canCloneCipher$(cipher, isAdminConsoleAction)),
        ).resolves.toBe(false);
      },
    );

    describe("while revealed", () => {
      const cipherId = "revealed-cipher" as CipherId;
      const revealedView = () =>
        ({ ...createRestrictedCipher(), id: cipherId, partial: false }) as unknown as CipherView;

      it.each<[string, (view: CipherView) => CipherView]>([
        [
          "the stored restricted cipher",
          () => ({ ...createRestrictedCipher(), id: cipherId }) as unknown as CipherView,
        ],
        ["the revealed view", (view) => view],
      ])("allows edit, delete and restore but not clone for %s", async (_, pick) => {
        const view = revealedView();
        revealed$.next(new Map([[cipherId, view]]));
        const cipher = pick(view);

        await expect(
          firstValueFrom(cipherAuthorizationService.canEditCipher$(cipher)),
        ).resolves.toBe(true);
        await expect(
          firstValueFrom(cipherAuthorizationService.canCloneCipher$(cipher)),
        ).resolves.toBe(false);
        await expect(
          firstValueFrom(cipherAuthorizationService.canDeleteCipher$(cipher)),
        ).resolves.toBe(true);
        await expect(
          firstValueFrom(cipherAuthorizationService.canRestoreCipher$(cipher)),
        ).resolves.toBe(true);
        expect(mockRevealedCipherService.revealed$).toHaveBeenCalledWith(mockUserId);
      });

      it("applies the normal permissions to a cipher that is no longer restricted", async () => {
        revealed$.next(new Map([[cipherId, revealedView()]]));
        const cipher = revealedView();

        await expect(
          firstValueFrom(cipherAuthorizationService.canEditCipher$(cipher)),
        ).resolves.toBe(true);
        await expect(
          firstValueFrom(cipherAuthorizationService.canCloneCipher$(cipher)),
        ).resolves.toBe(true);
        await expect(
          firstValueFrom(cipherAuthorizationService.canDeleteCipher$(cipher)),
        ).resolves.toBe(true);
      });
    });
  });
});
