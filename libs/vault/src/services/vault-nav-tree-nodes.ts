import { CollectionView } from "@bitwarden/common/admin-console/models/collections";
import { getNestedCollectionTree } from "@bitwarden/common/admin-console/utils/collection-utils";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { OrganizationId } from "@bitwarden/common/types/guid";
import { TreeNode } from "@bitwarden/common/vault/models/domain/tree-node";
import { FolderView } from "@bitwarden/common/vault/models/view/folder.view";
import {
  CipherViewLike,
  CipherViewLikeUtils,
} from "@bitwarden/common/vault/utils/cipher-view-like-utils";
import { getNestedFolderTree } from "@bitwarden/common/vault/utils/folder-utils";
import { TreeViewNode } from "@bitwarden/components";

import { NO_FOLDER } from "../utils/vault-filter-predicates";

export const VaultNavTreeNodeKind = Object.freeze({
  Folder: "folder",
  NoFolder: "noFolder",
  SharedFolder: "sharedFolder",
  /** The non-selectable "Pinned" header above an organization's pinned shared folders. */
  PinnedGroup: "pinnedGroup",
} as const);
export type VaultNavTreeNodeKind = (typeof VaultNavTreeNodeKind)[keyof typeof VaultNavTreeNodeKind];

export interface VaultNavTreeNodeData {
  kind: VaultNavTreeNodeKind;
  /** The folder id, collection id, or NO_FOLDER. */
  entityId?: string;
  /** Set for SharedFolder. */
  organizationId?: OrganizationId;
}

export type VaultNavTreeNode = TreeViewNode<VaultNavTreeNodeData>;

export const PINNED_GROUP_ID = "pinned";

/** Prefixes the id of every node inside the Pinned group, keeping ids unique across the tree. */
export const PINNED_ID_PREFIX = "pinned:";

export const toPinnedNodeId = (id: string): string => `${PINNED_ID_PREFIX}${id}`;

export const isPinnedNodeId = (id: string): boolean => id.startsWith(PINNED_ID_PREFIX);

/** The real folder id behind a node id; ids outside the Pinned group come back unchanged. */
export const toRealNodeId = (id: string): string =>
  isPinnedNodeId(id) ? id.slice(PINNED_ID_PREFIX.length) : id;

const isActive = (cipher: CipherViewLike): boolean =>
  !CipherViewLikeUtils.isDeleted(cipher) && !CipherViewLikeUtils.isArchived(cipher);

/**
 * Active items per folder id, with {@link NO_FOLDER} holding the items filed in no folder, personal
 * and organization items alike.
 */
export function countFolders(ciphers: readonly CipherViewLike[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const cipher of ciphers) {
    if (!isActive(cipher)) {
      continue;
    }
    const key = cipher.folderId ? String(cipher.folderId) : NO_FOLDER;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

/**
 * The ids of the active items in each collection, grouped by organization, in a single pass. A set
 * per collection, because an item can sit in several collections and must count once per subtree.
 */
export function countCollectionsByOrganization(
  ciphers: readonly CipherViewLike[],
): Map<string, Map<string, Set<string>>> {
  const byOrganization = new Map<string, Map<string, Set<string>>>();
  for (const cipher of ciphers) {
    if (!cipher.organizationId || !isActive(cipher)) {
      continue;
    }
    const organizationKey = String(cipher.organizationId);
    let idsByCollection = byOrganization.get(organizationKey);
    for (const collectionId of cipher.collectionIds ?? []) {
      if (idsByCollection === undefined) {
        idsByCollection = new Map<string, Set<string>>();
        byOrganization.set(organizationKey, idsByCollection);
      }
      const key = String(collectionId);
      const ids = idsByCollection.get(key) ?? new Set<string>();
      ids.add(String(cipher.id));
      idsByCollection.set(key, ids);
    }
  }
  return byOrganization;
}

function accessibleNameFor(
  name: string,
  count: number,
  i18nService: I18nService,
): string | undefined {
  if (count < 1) {
    return undefined;
  }
  return count === 1
    ? i18nService.t("navTreeItemCountOne", name)
    : i18nService.t("navTreeItemCount", name, count);
}

function withCount(
  node: VaultNavTreeNode,
  count: number,
  i18nService: I18nService,
): VaultNavTreeNode {
  if (count < 1) {
    return node;
  }
  return { ...node, count, accessibleName: accessibleNameFor(node.label, count, i18nService) };
}

export type BuildFolderNodesParams = {
  folders: readonly FolderView[];
  counts: ReadonlyMap<string, number>;
  i18nService: I18nService;
};

/**
 * The user's folders nested by their "/" names, followed by a "No folder" node. An account with no
 * folders yields no nodes at all, so the nav can show its empty state.
 */
export function buildFolderNodes({
  folders,
  counts,
  i18nService,
}: BuildFolderNodesParams): VaultNavTreeNode[] {
  // The folder service appends a placeholder with an empty id for items in no folder.
  const real = folders.filter((folder) => !!folder.id);
  if (real.length === 0) {
    return [];
  }

  // The tree helper works on copies whose names are cut down to the last segment.
  const rawNames = new Map(real.map((folder) => [folder.id, folder.name]));

  const toNode = (treeNode: TreeNode<FolderView>): VaultNavTreeNode => {
    const children = treeNode.children.map(toNode);
    const count =
      (counts.get(treeNode.node.id) ?? 0) +
      children.reduce((sum, child) => sum + (child.count ?? 0), 0);
    return withCount(
      {
        id: treeNode.node.id,
        // A name made only of delimiters has no segment left to label the node with.
        label: treeNode.node.name || rawNames.get(treeNode.node.id) || "",
        icon: "bwi-folder",
        children: children.length > 0 ? children : undefined,
        data: { kind: VaultNavTreeNodeKind.Folder, entityId: treeNode.node.id },
      },
      count,
      i18nService,
    );
  };

  const nodes = getNestedFolderTree([...real], i18nService).map(toNode);

  nodes.push(
    withCount(
      {
        id: NO_FOLDER,
        label: i18nService.t("noneFolder"),
        icon: "bwi-folder",
        data: { kind: VaultNavTreeNodeKind.NoFolder, entityId: NO_FOLDER },
      },
      counts.get(NO_FOLDER) ?? 0,
      i18nService,
    ),
  );
  return nodes;
}

export type BuildSharedFolderNodesParams = {
  organizationId: OrganizationId;
  /** Every collection the user holds; those of other organizations are ignored. */
  collections: readonly CollectionView[];
  idsByCollection: ReadonlyMap<string, ReadonlySet<string>>;
  /** The pinned collection ids, which may name folders that do not resolve; those are skipped. */
  pinnedIds?: readonly string[];
  i18nService: I18nService;
};

const asPinnedCopy = (node: VaultNavTreeNode): VaultNavTreeNode => ({
  ...node,
  id: toPinnedNodeId(node.id),
  children: node.children?.map(asPinnedCopy),
});

/**
 * One organization's shared folders nested by their "/" names. The user's default "My items"
 * collection is left out. An organization with none yields no nodes.
 *
 * With pinned folders that resolve, a "Pinned" group node comes first. It holds a copy of each
 * pinned folder, with its subtree, sorted by name as the pinned nav sorts them. The copies carry
 * prefixed ids and the real `entityId`. A folder pinned alongside an ancestor appears twice, as in
 * the pinned nav.
 */
export function buildSharedFolderNodes({
  organizationId,
  collections,
  idsByCollection,
  pinnedIds = [],
  i18nService,
}: BuildSharedFolderNodesParams): VaultNavTreeNode[] {
  const shared = collections.filter(
    (collection) => collection.organizationId === organizationId && !collection.isDefaultCollection,
  );

  // Returns the ids under the node as well, so a parent counts an item filed in several of its
  // folders once.
  const toNode = (
    treeNode: TreeNode<CollectionView>,
  ): { node: VaultNavTreeNode; ids: Set<string> } => {
    const ids = new Set(idsByCollection.get(treeNode.node.id));
    const children = treeNode.children.map(toNode);
    for (const child of children) {
      child.ids.forEach((id) => ids.add(id));
    }
    return {
      ids,
      node: withCount(
        {
          id: treeNode.node.id,
          label: treeNode.node.name,
          icon: "bwi-shared-folder",
          children: children.length > 0 ? children.map((child) => child.node) : undefined,
          data: {
            kind: VaultNavTreeNodeKind.SharedFolder,
            entityId: treeNode.node.id,
            organizationId,
          },
        },
        ids.size,
        i18nService,
      ),
    };
  };

  // Copied because the tree helper sorts the array it is handed.
  const tree = getNestedCollectionTree([...shared]).map((treeNode) => toNode(treeNode).node);

  const pinned = new Set(pinnedIds);
  const pinnedCopies: VaultNavTreeNode[] = [];
  const collectPinned = (nodes: readonly VaultNavTreeNode[]) => {
    for (const node of nodes) {
      if (pinned.has(node.id)) {
        pinnedCopies.push(asPinnedCopy(node));
      }
      collectPinned(node.children ?? []);
    }
  };
  collectPinned(tree);
  if (pinnedCopies.length === 0) {
    return tree;
  }

  pinnedCopies.sort((a, b) => a.label.localeCompare(b.label));
  return [
    {
      id: PINNED_GROUP_ID,
      label: i18nService.t("pinned"),
      icon: "bwi-pin",
      selectable: false,
      children: pinnedCopies,
      data: { kind: VaultNavTreeNodeKind.PinnedGroup },
    },
    ...tree,
  ];
}

export const collectIds = (
  nodes: readonly TreeViewNode[],
  ids = new Set<string>(),
): Set<string> => {
  for (const node of nodes) {
    ids.add(node.id);
    collectIds(node.children ?? [], ids);
  }
  return ids;
};
