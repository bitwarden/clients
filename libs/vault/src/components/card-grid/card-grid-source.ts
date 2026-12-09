import { CollectionView } from "@bitwarden/common/admin-console/models/collections";
import {
  getFlatCollectionTree,
  getNestedCollectionTree,
} from "@bitwarden/common/admin-console/utils/collection-utils";
import { TreeNode } from "@bitwarden/common/vault/models/domain/tree-node";
import { FolderView } from "@bitwarden/common/vault/models/view/folder.view";
import { ServiceUtils } from "@bitwarden/common/vault/service-utils";
import { CipherViewLike } from "@bitwarden/common/vault/utils/cipher-view-like-utils";
import { getNestedFolderTree } from "@bitwarden/common/vault/utils/folder-utils";
import { BitwardenIcon } from "@bitwarden/components";

import { myFolderItemCounts, subtreeIds } from "../../models/folder-table-row";
import {
  folderCommands,
  scopedFolderId,
  scopedSharedFolderId,
  VaultScope,
  vaultScopeCommands,
  VaultScopeType,
} from "../../models/vault-scope";
import { sharedFolderName } from "../../utils/shared-folder-name";
import { sharedFolderItemCounts } from "../shared-folders/shared-folder-rows";

/** A single child folder, resolved to the route its card links to. */
export type CardGridCard = {
  id: string;
  name: string;
  commands: string[];
  icon: BitwardenIcon;

  /** How many folders sit directly inside this one. */
  nestedCount: number;

  /** Items in this folder and every folder nested beneath it, each counted once. */
  itemCount: number;
};

/** The i18n keys of a message that counts folders: one for exactly one, one for any other number. */
export type CountKeys = { singular: string; plural: string };

/**
 * What the card grid renders for a scope: the folder in view, its child cards, and the copy and
 * icon that go with the kind of folder they are. The grid reads this and nothing else, so it holds
 * no knowledge of which kind of folder it is showing.
 */
export type CardGridSource = {
  /** The own name of the folder in view, titling the grid. */
  parentName: string;

  /** The direct children of the folder in view, in display order. */
  cards: CardGridCard[];

  /** The i18n key of the grid's title, which takes {@link parentName}. */
  titleKey: string;

  /** The messages for the sentence counting {@link cards}. */
  countKeys: CountKeys;

  /** The messages for each card's subtext, counting the folders nested inside it. */
  nestedKeys: CountKeys;
};

/**
 * The folders the grid draws from: the collections of the vault in view for a shared folder's
 * page, the user's own folders for a My folder's page. Which of the two is read is the scope's
 * call — see {@link resolveCardGridSource}.
 */
export type CardGridData = {
  collections: CollectionView[];
  folders: FolderView[];

  /** Every item the user holds, for each card's item count. */
  ciphers: CipherViewLike[];
};

/**
 * Resolves what the grid shows for a scope — `undefined` for a scope that names no folder, or one
 * {@link data} does not hold.
 */
export function resolveCardGridSource(
  scope: VaultScope,
  data: CardGridData,
): CardGridSource | undefined {
  switch (scope.type) {
    case VaultScopeType.Organization:
      return sharedFolderSource(scope, data.collections, data.ciphers);
    case VaultScopeType.Folder:
      return myFolderSource(scope, data.folders, data.ciphers);
    default:
      return undefined;
  }
}

function sharedFolderSource(
  scope: Extract<VaultScope, { type: typeof VaultScopeType.Organization }>,
  collections: CollectionView[],
  ciphers: CipherViewLike[],
): CardGridSource | undefined {
  const collectionId = scopedSharedFolderId(scope);
  if (collectionId == null) {
    return undefined;
  }

  const node = findNode(getNestedCollectionTree(collections), collectionId);
  if (node == null) {
    return undefined;
  }

  // Each descendant pooled under the child card it sits beneath.
  const cardOf = new Map<string, string>();
  for (const child of node.children) {
    for (const descendant of getFlatCollectionTree([child])) {
      cardOf.set(descendant.id, child.node.id);
    }
  }
  const itemCounts = sharedFolderItemCounts(ciphers, scope.organizationId, (collectionId) =>
    cardOf.get(collectionId),
  );

  return {
    // Read off the tree's clones: each is named by its path below its parent in the tree — its own
    // name, or "Platform/API" when the member can't see the folder in between, which keeps
    // such a folder distinguishable from a same-named sibling.
    parentName: node.node.name,
    cards: node.children.map(({ node: child, children }) => ({
      id: child.id,
      name: child.name,
      commands: sharedFolderRoute(scope, child),
      icon: "bwi-shared-folder",
      nestedCount: children.length,
      itemCount: itemCounts.get(child.id) ?? 0,
    })),
    titleKey: "sharedFoldersInParent",
    countKeys: { singular: "sharedFolderSingular", plural: "sharedFolderCount" },
    nestedKeys: { singular: "nestedSharedFolderSingular", plural: "nestedSharedFolderCount" },
  };
}

/**
 * The route a child shared folder's card links to: this vault, drilled into that folder. A folder's
 * route names the vault it lives in rather than the path taken through its ancestors, so drilling
 * deeper replaces the `:collectionId` segment rather than adding to it — see
 * {@link vaultScopeCommands}.
 */
function sharedFolderRoute(scope: VaultScope, folder: CollectionView): string[] {
  return vaultScopeCommands(
    scope.type === VaultScopeType.Organization ? { ...scope, collectionId: folder.id } : scope,
  );
}

function myFolderSource(
  scope: VaultScope,
  folders: FolderView[],
  ciphers: CipherViewLike[],
): CardGridSource | undefined {
  const folderId = scopedFolderId(scope);
  if (folderId == null) {
    return undefined;
  }

  // A folder with no name has no place in the path tree, so it can neither be drilled into nor
  // nest anything — the My folders table lists it flat for the same reason.
  const node = findNode(getNestedFolderTree(folders.filter((folder) => !!folder.name)), folderId);
  if (node == null) {
    return undefined;
  }

  // Each descendant pooled under the child card it sits beneath.
  const cardOf = new Map<string, string>();
  for (const child of node.children) {
    for (const id of subtreeIds(child)) {
      cardOf.set(id, child.node.id);
    }
  }
  const itemCounts = myFolderItemCounts(ciphers, (folderId) => cardOf.get(folderId));

  return {
    parentName: sharedFolderName(node.node),
    cards: node.children.map(({ node: child, children }) => ({
      id: child.id,
      name: sharedFolderName(child),
      commands: folderCommands(child.id),
      icon: "bwi-folder",
      nestedCount: children.length,
      itemCount: itemCounts.get(child.id) ?? 0,
    })),
    titleKey: "foldersInParent",
    countKeys: { singular: "folderSingular", plural: "folderCount" },
    nestedKeys: { singular: "nestedFolderSingular", plural: "nestedFolderCount" },
  };
}

function findNode<T extends CollectionView | FolderView>(
  tree: TreeNode<T>[],
  id: string,
): TreeNode<T> | undefined {
  // Predates strict null checks: a miss comes back as `null` despite the signature.
  return ServiceUtils.getTreeNodeObjectFromList(tree, id) ?? undefined;
}
