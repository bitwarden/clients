import { FolderView } from "../models/view/folder.view";

import { composeFolderName, getNestedFolderTree, parseFolderName } from "./folder-utils";

describe("parseFolderName", () => {
  it("returns a top-level name with no parent", () => {
    expect(parseFolderName("Family")).toEqual({ name: "Family" });
  });

  it("splits a nested name at the last delimiter", () => {
    expect(parseFolderName("Family/Home/Utilities")).toEqual({
      name: "Utilities",
      parent: "Family/Home",
    });
  });

  it("ignores leading and trailing delimiters", () => {
    expect(parseFolderName("/Family/House/")).toEqual({ name: "House", parent: "Family" });
  });

  it("handles an empty name", () => {
    expect(parseFolderName("")).toEqual({ name: "" });
  });
});

describe("composeFolderName", () => {
  it("returns the name alone when there is no parent", () => {
    expect(composeFolderName(undefined, "Family")).toBe("Family");
    expect(composeFolderName(null, "Family")).toBe("Family");
    expect(composeFolderName("", "Family")).toBe("Family");
  });

  it("joins the name onto the parent path", () => {
    expect(composeFolderName("Family/Home", "Utilities")).toBe("Family/Home/Utilities");
  });

  it("round-trips with parseFolderName", () => {
    const { name, parent } = parseFolderName("Family/House");

    expect(composeFolderName(parent, name)).toBe("Family/House");
  });
});

describe("getNestedFolderTree", () => {
  const folder = (id: string, name: string): FolderView =>
    Object.assign(new FolderView(), { id, name });

  it("orders numbered folders naturally without an i18n service", () => {
    const tree = getNestedFolderTree([
      folder("0", "0"),
      folder("1", "1"),
      folder("10", "10"),
      folder("11", "11"),
      folder("2", "2"),
    ]);

    expect(tree.map((node) => node.node.name)).toEqual(["0", "1", "2", "10", "11"]);
  });

  it("orders nested folders naturally as well", () => {
    const tree = getNestedFolderTree([
      folder("root", "Work"),
      folder("a", "Work/1"),
      folder("b", "Work/10"),
      folder("c", "Work/2"),
    ]);

    expect(tree[0].children.map((node) => node.node.name)).toEqual(["1", "2", "10"]);
  });
});
