import { UrlTree } from "@angular/router";

import { OrganizationId } from "@bitwarden/common/types/guid";

import { FOLDERS_ROUTE, SHARED_FOLDERS_ROUTE } from "../../models/vault-scope";
import { toRealNodeId } from "../../services/vault-nav-tree-nodes";

export type NavTreeSelection =
  | { kind: "folder"; folderId: string }
  | { kind: "sharedFolder"; organizationId: OrganizationId; collectionId: string };

/**
 * The tree node a URL names: `/folders/:folderId` for a folder, or
 * `/<vault base>/:organizationId/shared-folders/:collectionId` for a shared folder. The list pages
 * and every other route name none. Query parameters and fragments are ignored.
 */
export function parseNavTreeSelection(url: UrlTree): NavTreeSelection | undefined {
  const segments = (url.root.children["primary"]?.segments ?? []).map((s) => s.path);

  if (segments.length === 2 && segments[0] === FOLDERS_ROUTE) {
    return { kind: "folder", folderId: segments[1] };
  }

  if (segments.length === 4 && segments[2] === SHARED_FOLDERS_ROUTE) {
    return {
      kind: "sharedFolder",
      organizationId: segments[1] as OrganizationId,
      collectionId: segments[3],
    };
  }

  return undefined;
}

/**
 * The node to highlight for the page in view. A pinned entry the user activated keeps the
 * highlight while the page it opened is in view, since the tree holds that folder twice; any other
 * navigation falls back to the folder's place in the tree.
 */
export function highlightedNodeId(
  selectedId: string | null,
  activatedPinnedId: string | null,
): string | null {
  if (selectedId == null) {
    return null;
  }
  return activatedPinnedId != null && toRealNodeId(activatedPinnedId) === selectedId
    ? activatedPinnedId
    : selectedId;
}
