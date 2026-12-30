import { ComponentFixture, TestBed } from "@angular/core/testing";

import { GovernanceTileComponent } from "./governance-tile.component";

describe("GovernanceTileComponent", () => {
  let fixture: ComponentFixture<GovernanceTileComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [GovernanceTileComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(GovernanceTileComponent);
    fixture.componentRef.setInput("label", "Shared folders covered");
    fixture.componentRef.setInput("value", "33%");
    fixture.componentRef.setInput("subLabel", "1 of 3 shared folders");
    fixture.detectChanges();
  });

  const part = (name: string): HTMLElement =>
    fixture.nativeElement.querySelector(`[data-testid="governance-tile-${name}"]`);

  it("renders the label, value and sub-label", () => {
    expect(part("label").textContent?.trim()).toBe("Shared folders covered");
    expect(part("value").textContent?.trim()).toBe("33%");
    expect(part("sub-label").textContent?.trim()).toBe("1 of 3 shared folders");
  });

  it("groups the value and sub-label under the label for assistive technology", () => {
    const tile: HTMLElement = fixture.nativeElement.querySelector(
      '[data-testid="governance-tile"]',
    );

    expect(tile.getAttribute("role")).toBe("group");
    expect(tile.getAttribute("aria-labelledby")).toBe(part("label").id);
    expect(tile.contains(part("value"))).toBe(true);
    expect(tile.contains(part("sub-label"))).toBe(true);
  });

  it("carries no icon and no status colour", () => {
    const element: HTMLElement = fixture.nativeElement;
    const classes = Array.from(element.querySelectorAll("*")).flatMap((node) =>
      Array.from(node.classList),
    );

    expect(element.querySelector("i, svg, bit-icon, bit-icon-tile")).toBeNull();
    expect(classes.filter((name) => /bwi|success|danger|warning|info/.test(name))).toEqual([]);
  });

  it("gives each tile its own label id", () => {
    const other = TestBed.createComponent(GovernanceTileComponent);
    other.componentRef.setInput("label", "Items covered");
    other.componentRef.setInput("value", "44%");
    other.componentRef.setInput("subLabel", "4 of 9 items");
    other.detectChanges();

    const otherLabel: HTMLElement = other.nativeElement.querySelector(
      '[data-testid="governance-tile-label"]',
    );
    expect(otherLabel.id).not.toBe(part("label").id);
  });
});
