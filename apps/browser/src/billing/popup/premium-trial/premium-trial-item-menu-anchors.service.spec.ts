import { TestBed } from "@angular/core/testing";

import { CipherId } from "@bitwarden/common/types/guid";

import { PremiumTrialItemMenuAnchors } from "./premium-trial-item-menu-anchors.service";

describe("PremiumTrialItemMenuAnchors", () => {
  const itemId = "item-1" as CipherId;
  let sut: PremiumTrialItemMenuAnchors;

  beforeEach(() => {
    sut = TestBed.inject(PremiumTrialItemMenuAnchors);
  });

  it("finds an item's button while it is on screen", () => {
    const button = document.createElement("button");
    sut.register(itemId, button);

    expect(sut.button(itemId)()).toBe(button);
    expect(sut.itemOf(button)).toBe(itemId);
  });

  it("follows the item to the button built when its row comes back into view", () => {
    const first = document.createElement("button");
    const remove = sut.register(itemId, first);
    const button = sut.button(itemId);

    remove();
    expect(button()).toBeUndefined();

    const rebuilt = document.createElement("button");
    sut.register(itemId, rebuilt);
    expect(button()).toBe(rebuilt);
  });

  it("keeps a newer button when an older one for the same item is removed", () => {
    const older = document.createElement("button");
    const removeOlder = sut.register(itemId, older);
    const newer = document.createElement("button");
    sut.register(itemId, newer);

    removeOlder();

    expect(sut.button(itemId)()).toBe(newer);
  });

  it("knows no item for a button that is not registered", () => {
    expect(sut.itemOf(document.createElement("button"))).toBeUndefined();
  });
});
