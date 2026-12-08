import { CollectionView } from "@bitwarden/common/admin-console/models/collections";
import { MY_ITEMS_ROUTE, VaultScope, VaultScopeType } from "@bitwarden/vault";

/**
 * The shared folder the scope has drilled into, for the gated banner, which reads the collection's
 * server-derived `hasEnabledAccessRule`. Unset on every other page, including an organization's
 * "My items", which is a page of the vault rather than a shared folder.
 */
export function gatedBannerCollection(
  scope: VaultScope,
  collections: readonly CollectionView[],
): CollectionView | undefined {
  if (
    scope.type !== VaultScopeType.Organization ||
    scope.collectionId == null ||
    scope.collectionId === MY_ITEMS_ROUTE
  ) {
    return undefined;
  }
  const { organizationId, collectionId } = scope;
  return collections.find(
    (collection) => collection.id === collectionId && collection.organizationId === organizationId,
  );
}
