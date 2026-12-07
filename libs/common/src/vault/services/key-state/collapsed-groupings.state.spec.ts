import { COLLAPSED_GROUPINGS } from "./collapsed-groupings.state";

describe("COLLAPSED_GROUPINGS", () => {
  it("clears on logout so a fresh login shows the tree expanded", () => {
    expect(COLLAPSED_GROUPINGS.clearOn).toContain("logout");
  });

  it("does not clear on lock so collapse state survives lock and unlock", () => {
    expect(COLLAPSED_GROUPINGS.clearOn).toEqual(["logout"]);
  });
});
