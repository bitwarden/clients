import {
  CollectionTypes,
  CollectionView,
} from "@bitwarden/common/admin-console/models/collections";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { CollectionId, OrganizationId } from "@bitwarden/common/types/guid";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { FolderView } from "@bitwarden/common/vault/models/view/folder.view";

import { NO_FOLDER } from "../utils/vault-filter-predicates";

import {
  VaultNavItemType,
  VaultNavItemViewModel,
  VaultsNavViewModel,
} from "./vault-nav-view-model";
import {
  ALL_ITEMS_SCOPE,
  ARCHIVE_ROUTE,
  cipherInScope,
  collectionInScope,
  collectionMenuTargetForScope,
  defaultUserCollectionId,
  defaultUserCollectionIds,
  folderNameForScope,
  foldersListCommands,
  hasMultipleVaults,
  isMyVaultScope,
  isPersonalOnly,
  MY_ITEMS_ROUTE,
  MY_VAULT_ROUTE,
  offersVaultChoice,
  organizationInScope,
  organizationNameForScope,
  organizationVaultPage,
  OrganizationVaultPage,
  parseVaultScope,
  resolveVaultScope,
  scopedFolderId,
  scopedSharedFolderId,
  scopeKey,
  SHARED_FOLDERS_ROUTE,
  sharedFolderNameForScope,
  TRASH_ROUTE,
  VaultScope,
  vaultScopeCommands,
  VaultScopeType,
  vaultScopeTitle,
} from "./vault-scope";

const organizationId = "1b2c3d4e-5f60-4a1b-8c2d-3e4f5a6b7c8d" as OrganizationId;
const otherOrganizationId = "9a8b7c6d-5e4f-4a3b-8c2d-1e2f3a4b5c6d" as OrganizationId;
const collectionId = "3c4d5e6f-7a8b-4c9d-8e1f-2a3b4c5d6e7f" as CollectionId;
const myItemsCollectionId = "5e6f7a8b-9c1d-4e2f-8a3b-4c5d6e7f8a9b" as CollectionId;

const myVaultScope: VaultScope = { type: VaultScopeType.MyVault };
const organizationScope: VaultScope = { type: VaultScopeType.Organization, organizationId };
const sharedFolderScope: VaultScope = {
  type: VaultScopeType.Organization,
  organizationId,
  collectionId,
};
const myItemsScope: VaultScope = {
  type: VaultScopeType.Organization,
  organizationId,
  collectionId: MY_ITEMS_ROUTE,
};
const trashScope: VaultScope = { type: VaultScopeType.Trash };
const archiveScope: VaultScope = { type: VaultScopeType.Archive };

const buildCipher = (cipherOrganizationId?: string, collectionIds: string[] = []) => {
  const cipher = new CipherView();
  cipher.id = "cipher-1";
  cipher.organizationId = cipherOrganizationId ?? null;
  cipher.collectionIds = collectionIds;
  return cipher;
};

const trashed = (cipher: CipherView) => Object.assign(cipher, { deletedDate: new Date() });
const archived = (cipher: CipherView) => Object.assign(cipher, { archivedDate: new Date() });

const buildCollection = (collectionOrganizationId: string) => {
  const collection = new CollectionView({
    id: "collection-1" as CollectionId,
    organizationId: collectionOrganizationId as OrganizationId,
    name: "Collection",
  });
  return collection;
};

const buildOrganization = (id: string) => ({ id }) as Organization;

const buildNavItem = (
  id: string,
  type: VaultNavItemType,
  navDefaultUserCollectionId?: CollectionId,
): VaultNavItemViewModel => ({
  id,
  label: id,
  icon: "bwi-user",
  type,
  defaultUserCollectionId: navDefaultUserCollectionId,
  enabled: true,
});

const buildNav = (
  vaults: VaultNavItemViewModel[],
  organizationDataOwnership = false,
): VaultsNavViewModel => ({ vaults, organizationDataOwnership });

const personalNav = buildNav([buildNavItem("user-1", VaultNavItemType.Personal)]);

/** An account under data ownership: one organization vault, with a "My items" collection. */
const dataOwnershipNav = buildNav(
  [buildNavItem(organizationId, VaultNavItemType.Organization, myItemsCollectionId)],
  true,
);

describe("parseVaultScope", () => {
  it("reads an absent segment as All items", () => {
    expect(parseVaultScope(undefined)).toEqual(ALL_ITEMS_SCOPE);
    expect(parseVaultScope(null)).toEqual(ALL_ITEMS_SCOPE);
  });

  it("reads the my-vault segment as the personal vault", () => {
    expect(parseVaultScope(MY_VAULT_ROUTE)).toEqual(myVaultScope);
  });

  it("reads the trash and archive segments as their own scopes", () => {
    expect(parseVaultScope(TRASH_ROUTE)).toEqual(trashScope);
    expect(parseVaultScope(ARCHIVE_ROUTE)).toEqual(archiveScope);
  });

  it("reads a guid as an organization vault", () => {
    expect(parseVaultScope(organizationId)).toEqual(organizationScope);
  });

  it("rejects a segment that names no vault", () => {
    expect(parseVaultScope("acme-corp")).toBeNull();
    expect(parseVaultScope("myVault")).toBeNull();
    expect(parseVaultScope("")).toBeNull();
  });

  // "My items" is a collection within an organization vault, never a vault of its own.
  it("rejects the my-items segment as a vault", () => {
    expect(parseVaultScope(MY_ITEMS_ROUTE)).toBeNull();
  });

  it("reads the No folder sentinel as a folder scope", () => {
    expect(parseVaultScope(null, null, NO_FOLDER)).toEqual({
      type: VaultScopeType.Folder,
      folderId: NO_FOLDER,
    });
  });

  describe("collection segment", () => {
    it("drills an organization vault into the shared folder it names", () => {
      expect(parseVaultScope(organizationId, collectionId)).toEqual(sharedFolderScope);
    });

    it("reads an absent collection segment as the whole vault", () => {
      expect(parseVaultScope(organizationId, null)).toEqual(organizationScope);
      expect(parseVaultScope(organizationId, undefined)).toEqual(organizationScope);
    });

    // A shared folder belongs to an organization, so no other scope can hold one.
    it("rejects a collection alongside any other vault", () => {
      expect(parseVaultScope(undefined, collectionId)).toBeNull();
      expect(parseVaultScope(MY_VAULT_ROUTE, collectionId)).toBeNull();
      expect(parseVaultScope(TRASH_ROUTE, collectionId)).toBeNull();
      expect(parseVaultScope(ARCHIVE_ROUTE, collectionId)).toBeNull();
    });

    it("rejects a collection segment that is no guid", () => {
      expect(parseVaultScope(organizationId, "engineering")).toBeNull();
      expect(parseVaultScope(organizationId, "")).toBeNull();
    });

    // The id behind it differs per member, so the URL carries the sentinel until the nav resolves
    // it — see resolveVaultScope.
    it("keeps the my-items sentinel for an organization vault", () => {
      expect(parseVaultScope(organizationId, MY_ITEMS_ROUTE)).toEqual(myItemsScope);
    });

    it("rejects the my-items sentinel alongside any other vault", () => {
      expect(parseVaultScope(undefined, MY_ITEMS_ROUTE)).toBeNull();
      expect(parseVaultScope(MY_VAULT_ROUTE, MY_ITEMS_ROUTE)).toBeNull();
      expect(parseVaultScope(TRASH_ROUTE, MY_ITEMS_ROUTE)).toBeNull();
      expect(parseVaultScope(ARCHIVE_ROUTE, MY_ITEMS_ROUTE)).toBeNull();
    });

    it("rejects a collection under a vault it has already rejected", () => {
      expect(parseVaultScope("acme-corp", collectionId)).toBeNull();
    });
  });
});

describe("isPersonalOnly", () => {
  it("is true for an account whose only vault is personal", () => {
    expect(isPersonalOnly(personalNav)).toBe(true);
  });

  it("is false once the account has a second vault", () => {
    const nav = buildNav([
      buildNavItem("user-1", VaultNavItemType.Personal),
      buildNavItem(organizationId, VaultNavItemType.Organization),
    ]);

    expect(isPersonalOnly(nav)).toBe(false);
  });

  // The lone vault is an organization's, and personal items may still exist outside it.
  it("is false when data ownership leaves one organization vault", () => {
    const nav = buildNav([buildNavItem(organizationId, VaultNavItemType.Organization)], true);

    expect(isPersonalOnly(nav)).toBe(false);
  });
});

describe("offersVaultChoice", () => {
  it("is false until the account's vaults load", () => {
    expect(offersVaultChoice(undefined)).toBe(false);
  });

  it("is false for a lone vault", () => {
    expect(offersVaultChoice(personalNav)).toBe(false);
  });

  it("is true for several vaults", () => {
    const nav = buildNav([
      buildNavItem("user-1", VaultNavItemType.Personal),
      buildNavItem(organizationId, VaultNavItemType.Organization),
    ]);

    expect(offersVaultChoice(nav)).toBe(true);
  });

  // The organization and its "My items" are two destinations even though the nav holds one vault.
  it("is true for one organization with a My items collection", () => {
    const nav = buildNav(
      [buildNavItem(organizationId, VaultNavItemType.Organization, myItemsCollectionId)],
      true,
    );

    expect(offersVaultChoice(nav)).toBe(true);
  });
});

describe("defaultUserCollectionIds", () => {
  it("collects every organization's My items collection", () => {
    const otherCollectionId = "other-my-items" as CollectionId;
    const nav = buildNav(
      [
        buildNavItem(organizationId, VaultNavItemType.Organization, myItemsCollectionId),
        buildNavItem(otherOrganizationId, VaultNavItemType.Organization, otherCollectionId),
      ],
      true,
    );

    expect(defaultUserCollectionIds(nav)).toEqual(
      new Set([myItemsCollectionId, otherCollectionId]),
    );
  });

  it("is empty until the account's vaults load", () => {
    expect(defaultUserCollectionIds(undefined).size).toBe(0);
  });
});

describe("resolveVaultScope", () => {
  it("resolves All items to the personal vault for a personal-only account", () => {
    expect(resolveVaultScope(ALL_ITEMS_SCOPE, personalNav)).toEqual(myVaultScope);
  });

  it("leaves All items alone for an account with more than one vault", () => {
    const nav = buildNav([
      buildNavItem("user-1", VaultNavItemType.Personal),
      buildNavItem(organizationId, VaultNavItemType.Organization),
    ]);

    expect(resolveVaultScope(ALL_ITEMS_SCOPE, nav)).toEqual(ALL_ITEMS_SCOPE);
  });

  it("leaves All items alone until the account's vaults load", () => {
    expect(resolveVaultScope(ALL_ITEMS_SCOPE, undefined)).toEqual(ALL_ITEMS_SCOPE);
  });

  it("passes every other scope through untouched", () => {
    expect(resolveVaultScope(trashScope, personalNav)).toEqual(trashScope);
    expect(resolveVaultScope(archiveScope, personalNav)).toEqual(archiveScope);
    expect(resolveVaultScope(organizationScope, personalNav)).toEqual(organizationScope);
    expect(resolveVaultScope(null, personalNav)).toBeNull();
  });

  it("keeps the shared folder a drilled-in scope names", () => {
    expect(resolveVaultScope(sharedFolderScope, personalNav)).toEqual(sharedFolderScope);
  });

  describe("the my-items segment", () => {
    it("resolves to the organization's My items collection", () => {
      expect(resolveVaultScope(myItemsScope, dataOwnershipNav)).toEqual({
        type: VaultScopeType.Organization,
        organizationId,
        collectionId: myItemsCollectionId,
      });
    });

    // Widening to the whole organization vault meanwhile would show items the URL did not ask for.
    it("stays unresolved until the account's vaults load", () => {
      expect(resolveVaultScope(myItemsScope, undefined)).toEqual(myItemsScope);
    });

    it("names no destination for an organization without a My items collection", () => {
      const nav = buildNav([
        buildNavItem("user-1", VaultNavItemType.Personal),
        buildNavItem(organizationId, VaultNavItemType.Organization),
      ]);

      expect(resolveVaultScope(myItemsScope, nav)).toBeNull();
    });

    it("names no destination for an organization the account has no vault for", () => {
      expect(
        resolveVaultScope(
          { ...myItemsScope, organizationId: otherOrganizationId },
          dataOwnershipNav,
        ),
      ).toBeNull();
    });
  });
});

describe("organizationVaultPage", () => {
  const resolvedMyItemsScope: VaultScope = {
    type: VaultScopeType.Organization,
    organizationId,
    collectionId: myItemsCollectionId,
  };

  it("classifies a non-organization scope as no organization page", () => {
    expect(organizationVaultPage(myVaultScope, dataOwnershipNav)).toBeUndefined();
  });

  it("classifies a whole organization vault as All vault items", () => {
    expect(organizationVaultPage(organizationScope, dataOwnershipNav)).toBe(
      OrganizationVaultPage.AllVaultItems,
    );
  });

  it("classifies the my-items sentinel as My items, before the nav resolves it", () => {
    expect(organizationVaultPage(myItemsScope, undefined)).toBe(OrganizationVaultPage.MyItems);
  });

  it("classifies the resolved My items collection as My items", () => {
    expect(organizationVaultPage(resolvedMyItemsScope, dataOwnershipNav)).toBe(
      OrganizationVaultPage.MyItems,
    );
  });

  it("classifies any other collection as a shared folder", () => {
    expect(organizationVaultPage(sharedFolderScope, dataOwnershipNav)).toBe(
      OrganizationVaultPage.SharedFolder,
    );
  });
});

describe("defaultUserCollectionId", () => {
  it("names the organization's My items collection", () => {
    expect(defaultUserCollectionId(organizationId, dataOwnershipNav)).toBe(myItemsCollectionId);
  });

  it("names none for an organization that has no such collection", () => {
    const nav = buildNav([buildNavItem(organizationId, VaultNavItemType.Organization)]);

    expect(defaultUserCollectionId(organizationId, nav)).toBeUndefined();
  });

  it("names none for an organization the account has no vault for", () => {
    expect(defaultUserCollectionId(otherOrganizationId, dataOwnershipNav)).toBeUndefined();
  });

  it("names none until the account's vaults load", () => {
    expect(defaultUserCollectionId(organizationId, undefined)).toBeUndefined();
  });

  // The personal vault's id is the user's, which no organization can collide with — but the check
  // costs nothing and keeps the two id spaces from being conflated.
  it("does not mistake the personal vault for an organization", () => {
    const nav = buildNav([
      buildNavItem(organizationId, VaultNavItemType.Personal, myItemsCollectionId),
    ]);

    expect(defaultUserCollectionId(organizationId, nav)).toBeUndefined();
  });
});

describe("vaultScopeCommands", () => {
  it.each([
    [ALL_ITEMS_SCOPE, ["/vault"]],
    [myVaultScope, ["/vault", MY_VAULT_ROUTE]],
    [organizationScope, ["/vault", organizationId]],
    [trashScope, ["/vault", TRASH_ROUTE]],
    [archiveScope, ["/vault", ARCHIVE_ROUTE]],
    [sharedFolderScope, ["/vault", organizationId, SHARED_FOLDERS_ROUTE, collectionId]],
    [myItemsScope, ["/vault", organizationId, MY_ITEMS_ROUTE]],
  ])("builds the route for %p", (scope: VaultScope, expected: string[]) => {
    expect(vaultScopeCommands(scope)).toEqual(expected);
  });

  it.each([
    [ALL_ITEMS_SCOPE, ["/tabs/vault"]],
    [myVaultScope, ["/tabs/vault", MY_VAULT_ROUTE]],
    [organizationScope, ["/tabs/vault", organizationId]],
    [trashScope, ["/tabs/vault", TRASH_ROUTE]],
    [archiveScope, ["/tabs/vault", ARCHIVE_ROUTE]],
    [sharedFolderScope, ["/tabs/vault", organizationId, SHARED_FOLDERS_ROUTE, collectionId]],
    [myItemsScope, ["/tabs/vault", organizationId, MY_ITEMS_ROUTE]],
  ])(
    "rebases the route onto a client's own base path for %p",
    (scope: VaultScope, expected: string[]) => {
      expect(vaultScopeCommands(scope, "/tabs/vault")).toEqual(expected);
    },
  );

  it("round-trips through parseVaultScope", () => {
    for (const scope of [
      ALL_ITEMS_SCOPE,
      myVaultScope,
      organizationScope,
      trashScope,
      archiveScope,
      sharedFolderScope,
      myItemsScope,
    ]) {
      // The collection is always the last segment, whether it followed the vault directly ("My
      // items") or the shared folders list a drill-in was reached from.
      const [, segment, ...rest] = vaultScopeCommands(scope);
      expect(parseVaultScope(segment, rest.at(-1))).toEqual(scope);
    }
  });
});

describe("scopeKey", () => {
  it("keys the aggregate scopes by their type", () => {
    expect(scopeKey(ALL_ITEMS_SCOPE)).toBe(VaultScopeType.AllItems);
    expect(scopeKey(myVaultScope)).toBe(VaultScopeType.MyVault);
    expect(scopeKey(trashScope)).toBe(VaultScopeType.Trash);
    expect(scopeKey(archiveScope)).toBe(VaultScopeType.Archive);
  });

  it("keys an organization vault by its id", () => {
    expect(scopeKey(organizationScope)).toBe(organizationId);
  });

  it("keys a shared folder drill-in apart from the vault it was reached from", () => {
    expect(scopeKey(sharedFolderScope)).toBe(`${organizationId}/${collectionId}`);
    expect(scopeKey(sharedFolderScope)).not.toBe(scopeKey(organizationScope));
  });

  it("keys the My items collection by its sentinel", () => {
    expect(scopeKey(myItemsScope)).toBe(`${organizationId}/${MY_ITEMS_ROUTE}`);
  });
});

describe("scopedSharedFolderId", () => {
  it("names the folder an organization vault has drilled into", () => {
    expect(scopedSharedFolderId(sharedFolderScope)).toBe(collectionId);
  });

  it("names an unresolved My items drill-in by its sentinel", () => {
    expect(scopedSharedFolderId(myItemsScope)).toBe(MY_ITEMS_ROUTE);
  });

  it.each([
    ["All items", ALL_ITEMS_SCOPE],
    ["the personal vault", myVaultScope],
    ["a whole organization vault", organizationScope],
    ["trash", trashScope],
    ["the archive", archiveScope],
  ])("names no folder for %s", (_name, scope: VaultScope) => {
    expect(scopedSharedFolderId(scope)).toBeUndefined();
  });
});

describe("cipherInScope", () => {
  it("keeps every active cipher for All items", () => {
    expect(cipherInScope(buildCipher(), ALL_ITEMS_SCOPE)).toBe(true);
    expect(cipherInScope(buildCipher(organizationId), ALL_ITEMS_SCOPE)).toBe(true);
  });

  it("keeps only individually owned ciphers for the personal vault", () => {
    expect(cipherInScope(buildCipher(), myVaultScope)).toBe(true);
    expect(cipherInScope(buildCipher(organizationId), myVaultScope)).toBe(false);
  });

  it("keeps only the organization's ciphers for an organization vault", () => {
    expect(cipherInScope(buildCipher(organizationId), organizationScope)).toBe(true);
    expect(cipherInScope(buildCipher(otherOrganizationId), organizationScope)).toBe(false);
    expect(cipherInScope(buildCipher(), organizationScope)).toBe(false);
  });

  describe("the No folder scope", () => {
    const noFolderScope: VaultScope = { type: VaultScopeType.Folder, folderId: NO_FOLDER };

    it("keeps unfiled personal and organization ciphers", () => {
      expect(cipherInScope(buildCipher(), noFolderScope)).toBe(true);
      expect(cipherInScope(buildCipher(organizationId), noFolderScope)).toBe(true);
    });

    it("keeps a cipher whose folder id is an empty string", () => {
      const emptyFolderId = Object.assign(buildCipher(), { folderId: "" });
      expect(cipherInScope(emptyFolderId, noFolderScope)).toBe(true);
    });

    it("names no real folder, and is titled No folder", () => {
      const i18n = { t: (key: string) => key } as unknown as I18nService;
      expect(scopedFolderId(noFolderScope)).toBeUndefined();
      expect(folderNameForScope(noFolderScope, [])).toBeUndefined();
      expect(vaultScopeTitle(noFolderScope, i18n, undefined)).toBe("noneFolder");
    });

    it("drops filed, deleted and archived ciphers", () => {
      const filed = Object.assign(buildCipher(), { folderId: "folder-1" });
      expect(cipherInScope(filed, noFolderScope)).toBe(false);
      expect(cipherInScope(trashed(buildCipher()), noFolderScope)).toBe(false);
      expect(cipherInScope(archived(buildCipher()), noFolderScope)).toBe(false);
    });
  });

  describe("a vault drilled into a shared folder", () => {
    it("keeps the folder's own ciphers", () => {
      expect(cipherInScope(buildCipher(organizationId, [collectionId]), sharedFolderScope)).toBe(
        true,
      );
    });

    it("keeps a cipher that belongs to the folder among others", () => {
      const cipher = buildCipher(organizationId, ["other-collection", collectionId]);

      expect(cipherInScope(cipher, sharedFolderScope)).toBe(true);
    });

    // A child folder's items arrive with the drill-in to the child.
    it("drops ciphers in the organization but outside the folder", () => {
      expect(
        cipherInScope(buildCipher(organizationId, ["other-collection"]), sharedFolderScope),
      ).toBe(false);
      expect(cipherInScope(buildCipher(organizationId), sharedFolderScope)).toBe(false);
    });

    it("drops ciphers from another organization that names the same folder", () => {
      const cipher = buildCipher(otherOrganizationId, [collectionId]);

      expect(cipherInScope(cipher, sharedFolderScope)).toBe(false);
    });

    // The sentinel is no collection id, so it matches none — resolveVaultScope trades it for the
    // id before the page narrows by it.
    it("keeps no ciphers for a My items drill-in that is still unresolved", () => {
      expect(cipherInScope(buildCipher(organizationId, [myItemsCollectionId]), myItemsScope)).toBe(
        false,
      );
    });

    it("drops the folder's trashed and archived ciphers", () => {
      expect(
        cipherInScope(trashed(buildCipher(organizationId, [collectionId])), sharedFolderScope),
      ).toBe(false);
      expect(
        cipherInScope(archived(buildCipher(organizationId, [collectionId])), sharedFolderScope),
      ).toBe(false);
    });
  });

  it.each([
    ["All items", ALL_ITEMS_SCOPE],
    ["the personal vault", myVaultScope],
    ["an organization vault", organizationScope],
  ])("drops trashed and archived ciphers from %s", (_name, scope: VaultScope) => {
    expect(cipherInScope(trashed(buildCipher(organizationId)), scope)).toBe(false);
    expect(cipherInScope(archived(buildCipher(organizationId)), scope)).toBe(false);
    expect(cipherInScope(trashed(buildCipher()), scope)).toBe(false);
    expect(cipherInScope(archived(buildCipher()), scope)).toBe(false);
  });

  describe("trash", () => {
    it("keeps trashed ciphers from every vault", () => {
      expect(cipherInScope(trashed(buildCipher()), trashScope)).toBe(true);
      expect(cipherInScope(trashed(buildCipher(organizationId)), trashScope)).toBe(true);
      expect(cipherInScope(trashed(buildCipher(otherOrganizationId)), trashScope)).toBe(true);
    });

    it("keeps a trashed cipher that was archived before it was deleted", () => {
      expect(cipherInScope(trashed(archived(buildCipher())), trashScope)).toBe(true);
    });

    it("drops active and archived ciphers", () => {
      expect(cipherInScope(buildCipher(), trashScope)).toBe(false);
      expect(cipherInScope(archived(buildCipher()), trashScope)).toBe(false);
    });
  });

  describe("archive", () => {
    it("keeps archived ciphers from every vault", () => {
      expect(cipherInScope(archived(buildCipher()), archiveScope)).toBe(true);
      expect(cipherInScope(archived(buildCipher(organizationId)), archiveScope)).toBe(true);
      expect(cipherInScope(archived(buildCipher(otherOrganizationId)), archiveScope)).toBe(true);
    });

    it("drops an archived cipher once it is trashed, which owns it from then on", () => {
      expect(cipherInScope(trashed(archived(buildCipher())), archiveScope)).toBe(false);
    });

    it("drops active and trashed ciphers", () => {
      expect(cipherInScope(buildCipher(), archiveScope)).toBe(false);
      expect(cipherInScope(trashed(buildCipher()), archiveScope)).toBe(false);
    });
  });
});

describe("collectionInScope", () => {
  it("keeps every collection for All items", () => {
    expect(collectionInScope(buildCollection(organizationId), ALL_ITEMS_SCOPE)).toBe(true);
  });

  it("drops every collection for the personal vault, which has none", () => {
    expect(collectionInScope(buildCollection(organizationId), myVaultScope)).toBe(false);
  });

  it("keeps only the organization's collections for an organization vault", () => {
    expect(collectionInScope(buildCollection(organizationId), organizationScope)).toBe(true);
    expect(collectionInScope(buildCollection(otherOrganizationId), organizationScope)).toBe(false);
  });

  it("keeps every collection for trash and archive, which span every vault", () => {
    expect(collectionInScope(buildCollection(organizationId), trashScope)).toBe(true);
    expect(collectionInScope(buildCollection(otherOrganizationId), archiveScope)).toBe(true);
  });
});

describe("isMyVaultScope", () => {
  it("is true only for the personal vault", () => {
    expect(isMyVaultScope(myVaultScope)).toBe(true);
    expect(isMyVaultScope(ALL_ITEMS_SCOPE)).toBe(false);
    expect(isMyVaultScope(organizationScope)).toBe(false);
    expect(isMyVaultScope(trashScope)).toBe(false);
    expect(isMyVaultScope(archiveScope)).toBe(false);
  });
});

describe("hasMultipleVaults", () => {
  it("is false until the account's vaults load", () => {
    expect(hasMultipleVaults(undefined)).toBe(false);
  });

  it("is false for a single vault", () => {
    expect(hasMultipleVaults(personalNav)).toBe(false);
  });

  it("is true once the account has a second vault", () => {
    const nav = buildNav([
      buildNavItem("user-1", VaultNavItemType.Personal),
      buildNavItem(organizationId, VaultNavItemType.Organization),
    ]);

    expect(hasMultipleVaults(nav)).toBe(true);
  });
});

describe("organizationNameForScope", () => {
  it("names none until the account's vaults load", () => {
    expect(organizationNameForScope(organizationScope, undefined)).toBeUndefined();
  });

  it("names the organization an organization vault is scoped to", () => {
    const nav = buildNav([
      buildNavItem("user-1", VaultNavItemType.Personal),
      buildNavItem(organizationId, VaultNavItemType.Organization),
    ]);

    expect(organizationNameForScope(organizationScope, nav)).toBe(organizationId);
  });

  it("names none for a scope the nav has no matching vault for", () => {
    expect(organizationNameForScope(organizationScope, personalNav)).toBeUndefined();
  });

  it("names none for a non-organization scope with more than one vault", () => {
    const nav = buildNav([
      buildNavItem("user-1", VaultNavItemType.Personal),
      buildNavItem(organizationId, VaultNavItemType.Organization),
    ]);

    expect(organizationNameForScope(ALL_ITEMS_SCOPE, nav)).toBeUndefined();
    expect(organizationNameForScope(myVaultScope, nav)).toBeUndefined();
  });

  // An organization-only account landing on the unscoped route never resolves to an
  // Organization scope (see resolveVaultScope), so this is the only way that page reaches the
  // org's name.
  it("names the account's one organization for All items, when it has no personal vault", () => {
    expect(organizationNameForScope(ALL_ITEMS_SCOPE, dataOwnershipNav)).toBe(organizationId);
  });

  // Same single-vault case, but for a Free/Families-tier org rather than a paid one — the nav
  // still holds exactly one non-personal vault, so it names it the same way.
  it("names the account's one organization for All items, when that vault is a Family vault", () => {
    const nav = buildNav([buildNavItem(organizationId, VaultNavItemType.Family)], true);

    expect(organizationNameForScope(ALL_ITEMS_SCOPE, nav)).toBe(organizationId);
  });
});

describe("sharedFolderNameForScope", () => {
  const collection = buildCollection(organizationId);

  it("names the shared folder a scope has drilled into", () => {
    const scope: VaultScope = {
      type: VaultScopeType.Organization,
      organizationId,
      collectionId: collection.id as CollectionId,
    };

    expect(sharedFolderNameForScope(scope, [collection])).toBe(collection.name);
  });

  it("names a nested shared folder by its own name, without its parent path", () => {
    const nested = new CollectionView({
      id: collectionId,
      organizationId,
      name: "Engineering/Backend",
    });

    expect(sharedFolderNameForScope(sharedFolderScope, [nested])).toBe("Backend");
  });

  it("names none for a scope naming no collection the list can resolve", () => {
    expect(sharedFolderNameForScope(sharedFolderScope, [])).toBeUndefined();
    expect(sharedFolderNameForScope(sharedFolderScope, [collection])).toBeUndefined();
  });

  it.each([
    ["All items", ALL_ITEMS_SCOPE],
    ["the personal vault", myVaultScope],
    ["a whole organization vault", organizationScope],
  ])("names none for %s, which drills into no collection", (_name, scope: VaultScope) => {
    expect(sharedFolderNameForScope(scope, [collection])).toBeUndefined();
  });
});

describe("collectionMenuTargetForScope", () => {
  const collection = new CollectionView({ id: collectionId, organizationId, name: "Engineering" });
  const organization = buildOrganization(organizationId);

  it("resolves the folder and its organization for a scope drilled into a real shared folder", () => {
    expect(collectionMenuTargetForScope(sharedFolderScope, [collection], [organization])).toEqual({
      collection,
      organization,
    });
  });

  it("resolves the folder with an undefined organization when the list has no match", () => {
    expect(collectionMenuTargetForScope(sharedFolderScope, [collection], [])).toEqual({
      collection,
      organization: undefined,
    });
  });

  it("resolves none for a folder the list can't find", () => {
    expect(collectionMenuTargetForScope(sharedFolderScope, [], [organization])).toBeUndefined();
  });

  it("resolves none for the organization's default collection, even if the list has it", () => {
    const defaultCollection = new CollectionView({
      id: collectionId,
      organizationId,
      name: "My items",
    });
    defaultCollection.type = CollectionTypes.DefaultUserCollection;

    expect(
      collectionMenuTargetForScope(sharedFolderScope, [defaultCollection], [organization]),
    ).toBeUndefined();
  });

  it("resolves none for the unresolved My items sentinel, which names no real collection id", () => {
    expect(
      collectionMenuTargetForScope(myItemsScope, [collection], [organization]),
    ).toBeUndefined();
  });

  it.each([
    ["All items", ALL_ITEMS_SCOPE],
    ["the personal vault", myVaultScope],
    ["a whole organization vault", organizationScope],
    ["Trash", trashScope],
    ["the Archive", archiveScope],
  ])("resolves none for %s, which drills into no collection", (_name, scope: VaultScope) => {
    expect(collectionMenuTargetForScope(scope, [collection], [organization])).toBeUndefined();
  });
});

describe("organizationInScope", () => {
  it("keeps every organization for All items", () => {
    expect(organizationInScope(buildOrganization(organizationId), ALL_ITEMS_SCOPE)).toBe(true);
  });

  it("drops every organization for the personal vault", () => {
    expect(organizationInScope(buildOrganization(organizationId), myVaultScope)).toBe(false);
  });

  it("keeps only the scoped organization for an organization vault", () => {
    expect(organizationInScope(buildOrganization(organizationId), organizationScope)).toBe(true);
    expect(organizationInScope(buildOrganization(otherOrganizationId), organizationScope)).toBe(
      false,
    );
  });

  it("keeps every organization for trash and archive, which span every vault", () => {
    expect(organizationInScope(buildOrganization(organizationId), trashScope)).toBe(true);
    expect(organizationInScope(buildOrganization(otherOrganizationId), archiveScope)).toBe(true);
  });
});

describe("a folder scope", () => {
  const folderId = "7d8e9f0a-1b2c-4d3e-8f4a-5b6c7d8e9f0a";
  const otherFolderId = "8e9f0a1b-2c3d-4e4f-9a5b-6c7d8e9f0a1b";
  const folderScope: VaultScope = { type: VaultScopeType.Folder, folderId };

  const inFolder = (id: string | undefined, cipher = buildCipher()) =>
    Object.assign(cipher, { folderId: id });

  describe("parseVaultScope", () => {
    it("names a folder from its segment", () => {
      expect(parseVaultScope(null, null, folderId)).toEqual(folderScope);
    });

    it("names no destination for a folder segment that is not a guid", () => {
      expect(parseVaultScope(null, null, "not-a-guid")).toBeNull();
    });

    it("names no destination for a folder segment alongside a vault or a collection", () => {
      expect(parseVaultScope(organizationId, null, folderId)).toBeNull();
      expect(parseVaultScope(null, collectionId, folderId)).toBeNull();
    });
  });

  it("builds its route from the folder's own page, outside the vault's base path", () => {
    expect(vaultScopeCommands(folderScope)).toEqual(["/folders", folderId]);
    expect(vaultScopeCommands(folderScope, "/tabs/vault")).toEqual(["/folders", folderId]);
  });

  it("builds the route to the My folders list", () => {
    expect(foldersListCommands()).toEqual(["/folders"]);
  });

  it("keys each folder apart from every other scope and folder", () => {
    expect(scopeKey(folderScope)).toBe(`${VaultScopeType.Folder}/${folderId}`);
    expect(scopeKey(folderScope)).not.toBe(scopeKey({ ...folderScope, folderId: otherFolderId }));
  });

  describe("cipherInScope", () => {
    it("keeps the folder's own items", () => {
      expect(cipherInScope(inFolder(folderId), folderScope)).toBe(true);
    });

    it("drops items in another folder or in none", () => {
      expect(cipherInScope(inFolder(otherFolderId), folderScope)).toBe(false);
      expect(cipherInScope(inFolder(undefined), folderScope)).toBe(false);
    });

    it("keeps an organization's item the user has filed in the folder", () => {
      expect(cipherInScope(inFolder(folderId, buildCipher(organizationId)), folderScope)).toBe(
        true,
      );
    });

    it("drops trashed and archived items", () => {
      expect(cipherInScope(trashed(inFolder(folderId)), folderScope)).toBe(false);
      expect(cipherInScope(archived(inFolder(folderId)), folderScope)).toBe(false);
    });
  });

  it("keeps every collection and organization, since its items span every vault", () => {
    expect(collectionInScope(buildCollection(organizationId), folderScope)).toBe(true);
    expect(organizationInScope(buildOrganization(otherOrganizationId), folderScope)).toBe(true);
  });

  describe("folderNameForScope", () => {
    const folder = (id: string, name: string) => Object.assign(new FolderView(), { id, name });

    it("names the folder by its own segment, without its parent path", () => {
      expect(folderNameForScope(folderScope, [folder(folderId, "Family/Kids")])).toBe("Kids");
    });

    it("is undefined when the folders don't hold it, or the scope names none", () => {
      expect(folderNameForScope(folderScope, [folder(otherFolderId, "Work")])).toBeUndefined();
      expect(folderNameForScope(ALL_ITEMS_SCOPE, [folder(folderId, "Work")])).toBeUndefined();
    });
  });
});
