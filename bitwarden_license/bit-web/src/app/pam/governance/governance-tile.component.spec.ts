import { ComponentFixture, TestBed } from "@angular/core/testing";
import { provideRouter } from "@angular/router";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { I18nMockService } from "@bitwarden/components";

import { GovernanceTileComponent } from "./governance-tile.component";

describe("GovernanceTileComponent", () => {
  let fixture: ComponentFixture<GovernanceTileComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [GovernanceTileComponent],
      providers: [
        provideRouter([]),
        {
          provide: I18nService,
          useValue: new I18nMockService({
            progressBar: "Progress bar",
            percentageCompleted: "$1% completed",
          }),
        },
      ],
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

  it("shows a caption without a progress bar", () => {
    fixture.componentRef.setInput("value", 3);
    fixture.componentRef.setInput("caption", "of 4 rules");
    fixture.detectChanges();
    expect(text()).toContain("of 4 rules");
    expect(fixture.nativeElement.querySelector("bit-progress-bar")).toBeNull();
  });

  it("renders progress only when given", () => {
    fixture.componentRef.setInput("value", 6);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector("bit-progress-bar")).toBeNull();

    fixture.componentRef.setInput("progress", { value: 6, total: 10, label: "6 of 10 protected" });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector("bit-progress-bar")).not.toBeNull();
    expect(text()).toContain("6 of 10 protected");
  });

  it("renders a link only with a target and label", () => {
    fixture.componentRef.setInput("value", 1);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector("a")).toBeNull();

    fixture.componentRef.setInput("link", ["/organizations", "o", "pam", "audit"]);
    fixture.componentRef.setInput("linkLabel", "View audit log");
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector("a")?.getAttribute("href")).toBe(
      "/organizations/o/pam/audit",
    );
  });

  it("draws a large figure for the hero", () => {
    fixture.componentRef.setInput("value", 7);
    fixture.componentRef.setInput("size", "large");
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector(".tw-text-5xl")).not.toBeNull();
  });

  it("emphasises only a non-zero figure", () => {
    fixture.componentRef.setInput("emphasis", true);
    fixture.componentRef.setInput("value", 0);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector(".tw-text-danger")).toBeNull();

    fixture.componentRef.setInput("value", 3);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector(".tw-text-danger")).not.toBeNull();
  });
});
