import { TestBed } from "@angular/core/testing";
import { Router, UrlTree, provideRouter } from "@angular/router";

import { highlightedNodeId, parseNavTreeSelection } from "./nav-tree-selection";

describe("parseNavTreeSelection", () => {
  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    router = TestBed.inject(Router);
  });

  const parse = (url: string) => parseNavTreeSelection(router.parseUrl(url) as UrlTree);

  test.each([
    ["/folders/abc", { kind: "folder", folderId: "abc" }],
    ["/folders/noFolder", { kind: "folder", folderId: "noFolder" }],
    ["/folders/abc?type=login", { kind: "folder", folderId: "abc" }],
    [
      "/vault/org-1/shared-folders/col-1",
      { kind: "sharedFolder", organizationId: "org-1", collectionId: "col-1" },
    ],
    [
      "/vault/org-1/shared-folders/col-1?search=x#top",
      { kind: "sharedFolder", organizationId: "org-1", collectionId: "col-1" },
    ],
  ])("%s names a node", (url, expected) => {
    expect(parse(url)).toEqual(expected);
  });

  test.each([
    "/folders",
    "/vault/org-1/shared-folders",
    "/vault/org-1",
    "/vault/org-1/my-items",
    "/vault",
    "/vault?type=login",
    "/send",
    "/",
  ])("%s names none", (url) => {
    expect(parse(url)).toBeUndefined();
  });
});

describe("highlightedNodeId", () => {
  it("highlights nothing without a selection", () => {
    expect(highlightedNodeId(null, "pinned:c1")).toBeNull();
  });

  it("highlights the tree entry when no pinned entry was activated", () => {
    expect(highlightedNodeId("c1", null)).toBe("c1");
  });

  it("highlights the pinned entry the page was opened from", () => {
    expect(highlightedNodeId("c1", "pinned:c1")).toBe("pinned:c1");
  });

  it("falls back to the tree entry once another page is in view", () => {
    expect(highlightedNodeId("c2", "pinned:c1")).toBe("c2");
  });
});
