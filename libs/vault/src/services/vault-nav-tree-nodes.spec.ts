import {
  CollectionType,
  CollectionTypes,
  CollectionView,
} from "@bitwarden/common/admin-console/models/collections";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { CollectionId, OrganizationId } from "@bitwarden/common/types/guid";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { FolderView } from "@bitwarden/common/vault/models/view/folder.view";

import { NO_FOLDER } from "../utils/vault-filter-predicates";

import {
  PINNED_GROUP_ID,
  VaultNavTreeNode,
  VaultNavTreeNodeKind,
  buildFolderNodes,
  buildSharedFolderNodes,
  countCollectionsByOrganization,
  countFolders,
  isPinnedNodeId,
  toPinnedNodeId,
  toRealNodeId,
} from "./vault-nav-tree-nodes";

const orgA = "org-a" as OrganizationId;
const orgB = "org-b" as OrganizationId;

const i18nService = {
  t: (key: string, ...args: unknown[]) => [key, ...args].join("|"),
  collator: null,
} as unknown as I18nService;

const folder = (id: string, name: string) => Object.assign(new FolderView(), { id, name });

const cipher = (
  id: string,
  props: Partial<Pick<CipherView, "folderId" | "organizationId" | "collectionIds">> & {
    deleted?: boolean;
    archived?: boolean;
  } = {},
) => {
  const view = new CipherView();
  view.id = id;
  view.folderId = props.folderId;
  view.organizationId = props.organizationId;
  view.collectionIds = props.collectionIds ?? [];
  view.deletedDate = props.deleted ? new Date() : null;
  view.archivedDate = props.archived ? new Date() : null;
  return view;
};

const collection = (
  id: string,
  name: string,
  organizationId: OrganizationId = orgA,
  type?: CollectionType,
) => {
  const view = new CollectionView({ id: id as CollectionId, organizationId, name });
  if (type != null) {
    view.type = type;
  }
  return view;
};

const find = (nodes: VaultNavTreeNode[], id: string): VaultNavTreeNode | undefined => {
  for (const node of nodes) {
    if (node.id === id) {
      return node;
    }
    const inChild = find(node.children ?? [], id);
    if (inChild) {
      return inChild;
    }
  }
  return undefined;
};

describe("countFolders", () => {
  it("counts personal and organization items per folder, and unfiled ones under NO_FOLDER", () => {
    const counts = countFolders([
      cipher("1", { folderId: "f1" }),
      cipher("2", { folderId: "f1", organizationId: orgA }),
      cipher("3"),
      cipher("4", { organizationId: orgA }),
    ]);

    expect(counts.get("f1")).toBe(2);
    expect(counts.get(NO_FOLDER)).toBe(2);
  });

  it("skips deleted and archived items", () => {
    const counts = countFolders([
      cipher("1", { folderId: "f1", deleted: true }),
      cipher("2", { folderId: "f1", archived: true }),
      cipher("3", { folderId: "f1" }),
    ]);

    expect(counts.get("f1")).toBe(1);
  });
});

describe("countCollectionsByOrganization", () => {
  it("groups the active items of every organization in one pass", () => {
    const byOrganization = countCollectionsByOrganization([
      cipher("1", { organizationId: orgA, collectionIds: ["c1"] }),
      cipher("2", { organizationId: orgB, collectionIds: ["x1"] }),
      cipher("3", { organizationId: orgA, collectionIds: ["c1"], deleted: true }),
      cipher("4", { collectionIds: ["c1"] }),
      cipher("5", { organizationId: orgA, collectionIds: ["c1"], archived: true }),
    ]);

    expect([...byOrganization.get(orgA)!.get("c1")!]).toEqual(["1"]);
    expect([...byOrganization.get(orgB)!.get("x1")!]).toEqual(["2"]);
    expect(byOrganization.size).toBe(2);
  });
});

describe("buildFolderNodes", () => {
  const build = (folders: FolderView[], counts = new Map<string, number>()) =>
    buildFolderNodes({ folders, counts, i18nService });

  it("emits no nodes when the account has no folders", () => {
    expect(build([])).toEqual([]);
    // The placeholder the folder service appends for items in no folder is not a folder.
    expect(build([folder("", "No folder")])).toEqual([]);
  });

  it("nests folders by '/', labels each with its last segment and sorts them", () => {
    const nodes = build([
      folder("3", "Work/Clients/Acme"),
      folder("1", "Work"),
      folder("2", "Work/Clients"),
      folder("0", "Banking"),
    ]);

    expect(nodes.map((n) => n.label)).toEqual(["Banking", "Work", "noneFolder"]);
    const work = find(nodes, "1")!;
    expect(work.children!.map((n) => n.label)).toEqual(["Clients"]);
    expect(find(nodes, "3")!.label).toBe("Acme");
    expect(find(nodes, "3")!.data).toEqual({ kind: VaultNavTreeNodeKind.Folder, entityId: "3" });
    expect(work.icon).toBe("bwi-folder");
  });

  it("trims leading and trailing slashes", () => {
    const nodes = build([folder("1", "/Work/"), folder("2", "/Work/Clients/")]);

    expect(find(nodes, "1")!.label).toBe("Work");
    expect(find(nodes, "2")!.label).toBe("Clients");
    expect(nodes[0].children!.map((n) => n.id)).toEqual(["2"]);
  });

  it("labels a folder named only by delimiters with its raw name and keeps its count", () => {
    const nodes = build([folder("1", "Work"), folder("2", "//")], new Map([["2", 3]]));

    expect(find(nodes, "2")).toMatchObject({ label: "//", count: 3 });
  });

  it("does not mutate the folders it is given", () => {
    const folders = [folder("1", "Work"), folder("2", "Work/Clients")];

    build(folders);

    expect(folders.map((f) => f.name)).toEqual(["Work", "Work/Clients"]);
  });

  it("renders a folder whose parent is missing as one node named by its whole path", () => {
    const nodes = build([folder("1", "A/C")]);

    expect(nodes.map((n) => n.label)).toEqual(["A/C", "noneFolder"]);
  });

  it("puts No folder last, never nested, with the sentinel id", () => {
    const nodes = build([folder("1", "Work")]);
    const last = nodes[nodes.length - 1];

    expect(last).toMatchObject({
      id: NO_FOLDER,
      label: "noneFolder",
      icon: "bwi-folder",
      data: { kind: VaultNavTreeNodeKind.NoFolder, entityId: NO_FOLDER },
    });
    expect(last.children).toBeUndefined();
  });

  it("rolls counts up to ancestors and counts No folder separately", () => {
    const nodes = build(
      [folder("1", "Work"), folder("2", "Work/Clients")],
      new Map([
        ["1", 2],
        ["2", 3],
        [NO_FOLDER, 4],
      ]),
    );

    expect(find(nodes, "1")!.count).toBe(5);
    expect(find(nodes, "2")!.count).toBe(3);
    expect(find(nodes, NO_FOLDER)!.count).toBe(4);
  });

  it("omits count and accessibleName at zero", () => {
    const nodes = build([folder("1", "Work")]);

    expect(find(nodes, "1")!.count).toBeUndefined();
    expect(find(nodes, "1")!.accessibleName).toBeUndefined();
    expect(find(nodes, NO_FOLDER)!.count).toBeUndefined();
  });

  it.each([
    [1, "navTreeItemCountOne|Work"],
    [4, "navTreeItemCount|Work|4"],
  ])("names a node holding %i items for assistive tech", (count, expected) => {
    const nodes = build([folder("1", "Work")], new Map([["1", count]]));

    expect(find(nodes, "1")!.accessibleName).toBe(expected);
  });
});

describe("pinned node ids", () => {
  it("prefixes, detects and strips", () => {
    expect(toPinnedNodeId("c1")).toBe("pinned:c1");
    expect(isPinnedNodeId("pinned:c1")).toBe(true);
    expect(isPinnedNodeId("c1")).toBe(false);
    expect(isPinnedNodeId(PINNED_GROUP_ID)).toBe(false);
    expect(toRealNodeId("pinned:c1")).toBe("c1");
    expect(toRealNodeId("c1")).toBe("c1");
  });
});

describe("buildSharedFolderNodes pinned group", () => {
  const collections = [
    collection("c1", "Eng"),
    collection("c2", "Eng/Platform"),
    collection("c3", "Design"),
  ];
  const build = (pinnedIds?: string[], cols = collections) =>
    buildSharedFolderNodes({
      organizationId: orgA,
      collections: cols,
      idsByCollection: new Map(),
      pinnedIds,
      i18nService,
    });

  it("has no group when nothing is pinned or no pinned id resolves", () => {
    expect(build().map((n) => n.id)).toEqual(["c3", "c1"]);
    expect(build([]).map((n) => n.id)).toEqual(["c3", "c1"]);
    expect(build(["gone", "x1"]).map((n) => n.id)).toEqual(["c3", "c1"]);
  });

  it("puts a non-selectable pin group first, with the full tree after it", () => {
    const nodes = build(["c1"]);

    expect(nodes.map((n) => n.id)).toEqual(["pinned", "c3", "c1"]);
    expect(nodes[0]).toMatchObject({
      icon: "bwi-pin",
      selectable: false,
      data: { kind: VaultNavTreeNodeKind.PinnedGroup },
    });
  });

  it("copies each pinned folder with its subtree under prefixed ids and the real entity id", () => {
    const group = build(["c1"])[0];

    expect(group.children).toHaveLength(1);
    expect(group.children![0]).toMatchObject({
      id: "pinned:c1",
      label: "Eng",
      data: { kind: VaultNavTreeNodeKind.SharedFolder, entityId: "c1", organizationId: orgA },
    });
    expect(group.children![0].children![0]).toMatchObject({
      id: "pinned:c2",
      data: { entityId: "c2" },
    });
  });

  it("sorts pinned entries by name, and lists a pinned descendant of a pinned folder twice", () => {
    const group = build(["c1", "c2", "c3"])[0];

    expect(group.children!.map((n) => n.id)).toEqual(["pinned:c3", "pinned:c1", "pinned:c2"]);
  });

  it("leaves the real tree's ids untouched", () => {
    const tree = build(["c1"]).slice(1);

    expect(tree.map((n) => n.id)).toEqual(["c3", "c1"]);
    expect(find(tree, "c2")).toBeDefined();
    expect(find(tree, "pinned:c2")).toBeUndefined();
  });

  it("ignores pinned folders of other organizations", () => {
    expect(build(["x1"], [...collections, collection("x1", "Ops", orgB)]).map((n) => n.id)).toEqual(
      ["c3", "c1"],
    );
  });
});

describe("buildSharedFolderNodes", () => {
  const build = (collections: CollectionView[], idsByCollection = new Map<string, Set<string>>()) =>
    buildSharedFolderNodes({ organizationId: orgA, collections, idsByCollection, i18nService });

  it("nests by '/' and labels each with its last segment", () => {
    const nodes = build([
      collection("c2", "Eng/Platform"),
      collection("c1", "Eng"),
      collection("c0", "Design"),
    ]);

    expect(nodes.map((n) => n.label)).toEqual(["Design", "Eng"]);
    expect(find(nodes, "c2")).toMatchObject({
      label: "Platform",
      icon: "bwi-shared-folder",
      data: { kind: VaultNavTreeNodeKind.SharedFolder, entityId: "c2", organizationId: orgA },
    });
  });

  it("nests each organization's folders on its own and ignores other organizations", () => {
    const nodes = build([collection("c1", "Eng"), collection("x1", "Eng", orgB)]);

    expect(nodes.map((n) => n.id)).toEqual(["c1"]);
  });

  it("leaves out the default My items collection", () => {
    const nodes = build([
      collection("c1", "Eng"),
      collection("d1", "My items", orgA, CollectionTypes.DefaultUserCollection),
    ]);

    expect(nodes.map((n) => n.id)).toEqual(["c1"]);
  });

  it("does not mutate the collections or reorder the array it is given", () => {
    const collections = [collection("c2", "Eng/Platform"), collection("c1", "Eng")];

    build(collections);

    expect(collections.map((c) => c.name)).toEqual(["Eng/Platform", "Eng"]);
    expect(collections.map((c) => c.id)).toEqual(["c2", "c1"]);
  });

  it("uses the shared folder icon at every level", () => {
    const nodes = build([
      collection("c1", "Eng"),
      collection("c2", "Eng/Platform"),
      collection("c3", "Eng/Platform/Infra"),
    ]);

    expect(["c1", "c2", "c3"].map((id) => find(nodes, id)!.icon)).toEqual([
      "bwi-shared-folder",
      "bwi-shared-folder",
      "bwi-shared-folder",
    ]);
  });

  it("counts an item filed in a parent and its child once", () => {
    const nodes = build(
      [collection("c1", "Eng"), collection("c2", "Eng/Platform")],
      new Map([
        ["c1", new Set(["i1", "i2"])],
        ["c2", new Set(["i2", "i3"])],
      ]),
    );

    expect(find(nodes, "c1")!.count).toBe(3);
    expect(find(nodes, "c2")!.count).toBe(2);
    expect(find(nodes, "c1")!.accessibleName).toBe("navTreeItemCount|Eng|3");
  });

  it("omits count and accessibleName for an empty folder", () => {
    const nodes = build([collection("c1", "Eng")]);

    expect(nodes[0].count).toBeUndefined();
    expect(nodes[0].accessibleName).toBeUndefined();
  });

  it("emits no nodes when the organization has none", () => {
    expect(build([])).toEqual([]);
  });
});
