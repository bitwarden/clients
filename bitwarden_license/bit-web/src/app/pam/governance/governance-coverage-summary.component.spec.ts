import { ComponentFixture, TestBed } from "@angular/core/testing";
import { provideRouter } from "@angular/router";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { I18nMockService } from "@bitwarden/components";

import { coverageStat, type CoverageSummary } from "./governance-coverage";
import { GovernanceCoverageSummaryComponent } from "./governance-coverage-summary.component";

const FULL: CoverageSummary = {
  gaps: 9,
  gapFolders: 4,
  folders: coverageStat(4, 8),
  items: coverageStat(47, 56),
};

describe("GovernanceCoverageSummaryComponent", () => {
  let fixture: ComponentFixture<GovernanceCoverageSummaryComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [GovernanceCoverageSummaryComponent],
      providers: [
        provideRouter([]),
        {
          provide: I18nService,
          useValue: new I18nMockService({
            pamGovernanceCoverageSummary: "Summary",
            pamGovernanceScanning: "Scanning items.",
            pamGovernanceCoverageGapsLabelRevised: "Coverage gaps",
            pamGovernanceCoverageGapsCaptionSharedFolderRevised: "Across __$1__ shared folders",
            pamGovernanceCoverageGapsCaptionOneSharedFolder: "Across 1 shared folder",
            pamGovernanceCoverageGapsNoneCaption: "All items are covered",
            pamGovernanceCoverageFoldersLabelSharedFolder: "Shared folders covered",
            pamGovernanceCoverageOfTotalFoldersSharedFolderRevised:
              "__$1__ of __$2__ shared folders",
            pamGovernanceCoverageItemsLabel: "Items covered",
            pamGovernanceCoverageOfTotalItemsRevised: "__$1__ of __$2__ items",
          }),
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(GovernanceCoverageSummaryComponent);
  });

  const render = (summary: CoverageSummary, loading = false) => {
    fixture.componentRef.setInput("summary", summary);
    fixture.componentRef.setInput("loading", loading);
    fixture.detectChanges();
  };
  const root = () => fixture.nativeElement as HTMLElement;
  const text = () => root().textContent ?? "";
  const tiles = () => root().querySelectorAll("app-governance-tile");

  it("shows the three cards under a summary heading", () => {
    render(FULL);
    expect(root().querySelector("h2")?.textContent).toContain("Summary");
    expect(tiles()).toHaveLength(3);
    expect(text()).toContain("Coverage gaps");
    expect(text()).toContain("9");
    expect(text()).toContain("Across 4 shared folders");
    expect(text()).toContain("50%");
    expect(text()).toContain("4 of 8 shared folders");
    expect(text()).toContain("84%");
    expect(text()).toContain("47 of 56 items");
  });

  it("derives each percent from its counts", () => {
    render({ gaps: 1, gapFolders: 1, folders: coverageStat(1, 3), items: coverageStat(2, 3) });
    expect(text()).toContain("33%");
    expect(text()).toContain("67%");
    expect(text()).toContain("1 of 3 shared folders");
    expect(text()).toContain("2 of 3 items");
  });

  it("renders a real zero gap count as 0", () => {
    render({ ...FULL, gaps: 0 });
    expect(text()).toContain("Coverage gaps");
    expect(tiles()[0].textContent).toContain("0");
  });

  it("says every item is covered when there are no gaps", () => {
    render({ ...FULL, gaps: 0, gapFolders: 0 });
    expect(tiles()[0].textContent).toContain("All items are covered");
  });

  it("uses the singular when the gaps sit in one shared folder", () => {
    render({ ...FULL, gapFolders: 1 });
    expect(tiles()[0].textContent).toContain("Across 1 shared folder");
    expect(tiles()[0].textContent).not.toContain("folders");
  });

  it.each([
    ["gaps", { ...FULL, gaps: null }, "Coverage gaps"],
    ["folders", { ...FULL, folders: null }, "Shared folders covered"],
    ["items", { ...FULL, items: null }, "Items covered"],
  ])("hides only the %s card when its metric is null", (_name, summary, label) => {
    render(summary);
    expect(tiles()).toHaveLength(2);
    expect(text()).not.toContain(label);
  });

  it("renders nothing, heading included, when every metric is null", () => {
    render({ gaps: null, gapFolders: null, folders: null, items: null });
    expect(root().querySelector("section, h2, app-governance-tile")).toBeNull();
    expect(text().trim()).toBe("");
  });

  it("shows skeleton cards and the status text, and no values, while loading", () => {
    render(FULL, true);
    expect(root().querySelectorAll("bit-skeleton")).toHaveLength(9);
    expect(root().querySelectorAll("[data-testid='governance-summary-skeleton']")).toHaveLength(3);
    expect(root().querySelector("[role='status']")?.textContent).toContain("Scanning items.");
    expect(root().querySelector("app-governance-tile")).toBeNull();
    expect(text()).not.toContain("Coverage gaps");
    expect(text()).not.toContain("50%");
  });

  it("shows the skeletons while loading even with every metric null", () => {
    render({ gaps: null, gapFolders: null, folders: null, items: null }, true);
    expect(root().querySelectorAll("bit-skeleton")).toHaveLength(9);
  });
});
