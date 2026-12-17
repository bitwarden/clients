import { ComponentFixture, TestBed } from "@angular/core/testing";

import { GovernanceTileComponent } from "./governance-tile.component";

describe("GovernanceTileComponent", () => {
  let fixture: ComponentFixture<GovernanceTileComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [GovernanceTileComponent],
    }).compileComponents();
    fixture = TestBed.createComponent(GovernanceTileComponent);
    fixture.componentRef.setInput("label", "Pending");
  });

  const text = () => (fixture.nativeElement as HTMLElement).textContent ?? "";

  it("shows the label and value", () => {
    fixture.componentRef.setInput("value", 7);
    fixture.detectChanges();
    expect(text()).toContain("Pending");
    expect(text()).toContain("7");
  });

  it("shows a real zero as 0 and has no dash, partial or unavailable look", () => {
    fixture.componentRef.setInput("value", 0);
    fixture.detectChanges();
    expect(text()).toContain("0");
    expect(text()).not.toContain("-");
    expect(text()).not.toContain("Unavailable");
    expect(text()).not.toContain("Partial");
  });

  it("shows a caption only when given", () => {
    fixture.componentRef.setInput("value", 3);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector(".tw-text-fg-body-subtle")).toBeNull();

    fixture.componentRef.setInput("caption", "of 4 rules");
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector(".tw-text-fg-body-subtle")?.textContent).toContain(
      "of 4 rules",
    );
  });

  it("has no icon tile, progress bar or link", () => {
    fixture.componentRef.setInput("value", 3);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector("bit-icon-tile")).toBeNull();
    expect(fixture.nativeElement.querySelector("bit-progress-bar")).toBeNull();
    expect(fixture.nativeElement.querySelector("a")).toBeNull();
  });

  it("draws a large figure for the hero", () => {
    fixture.componentRef.setInput("value", 7);
    fixture.componentRef.setInput("size", "large");
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector(".tw-text-5xl")).not.toBeNull();
  });
});
