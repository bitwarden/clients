import { CollectionView } from "@bitwarden/common/admin-console/models/collections";
import { CollectionId, OrganizationId } from "@bitwarden/common/types/guid";
import { ALL_ITEMS_SCOPE, MY_ITEMS_ROUTE, VaultScopeType } from "@bitwarden/vault";

import { gatedBannerCollection } from "./gated-banner-target";

describe("gatedBannerCollection", () => {
  const organizationId = "org-id" as OrganizationId;
  const collectionId = "collection-id" as CollectionId;
  const collection = { id: collectionId, organizationId } as CollectionView;
  const otherOrganizationsCollection = {
    id: collectionId,
    organizationId: "other-org" as OrganizationId,
  } as CollectionView;

  it("returns the shared folder the scope drilled into", () => {
    expect(
      gatedBannerCollection({ type: VaultScopeType.Organization, organizationId, collectionId }, [
        otherOrganizationsCollection,
        collection,
      ]),
    ).toBe(collection);
  });

  it("is unset when the collection is not loaded", () => {
    expect(
      gatedBannerCollection(
        { type: VaultScopeType.Organization, organizationId, collectionId },
        [],
      ),
    ).toBeUndefined();
  });

  it("is unset for an organization's whole vault", () => {
    expect(
      gatedBannerCollection({ type: VaultScopeType.Organization, organizationId }, [collection]),
    ).toBeUndefined();
  });

  it("is unset for an organization's My items", () => {
    expect(
      gatedBannerCollection(
        { type: VaultScopeType.Organization, organizationId, collectionId: MY_ITEMS_ROUTE },
        [collection],
      ),
    ).toBeUndefined();
  });

  it("is unset outside an organization vault", () => {
    expect(gatedBannerCollection(ALL_ITEMS_SCOPE, [collection])).toBeUndefined();
    expect(
      gatedBannerCollection({ type: VaultScopeType.Folder, folderId: "f" }, [collection]),
    ).toBeUndefined();
  });
});
