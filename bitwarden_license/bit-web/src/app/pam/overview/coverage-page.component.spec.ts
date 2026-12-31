import { NO_ERRORS_SCHEMA } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { ActivatedRoute, provideRouter } from "@angular/router";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject } from "rxjs";

import { GovernanceSdkService, GovernanceSummary } from "@bitwarden/bit-pam";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { OrganizationId } from "@bitwarden/common/types/guid";
import { I18nMockService } from "@bitwarden/components";
import { HeaderModule } from "@bitwarden/web-vault/app/layouts/header/header.module";

import { CoveragePageComponent } from "./coverage-page.component";

const ORGANIZATION_ID = "org-1" as OrganizationId;
const OTHER_ORGANIZATION_ID = "org-2" as OrganizationId;

/** The numbers in the Figma frame. */
const FIGMA_SUMMARY: GovernanceSummary = {
  collections: { total: 3, gated: 1, ungated: 2 },
  items: { total: 9, gated: 4, ungated: 5, gapped: 2 },
  rules: { enabled: 2 },
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("CoveragePageComponent", () => {
  let fixture: ComponentFixture<CoveragePageComponent>;
  let governanceSdkService: MockProxy<GovernanceSdkService>;
  let logService: MockProxy<LogService>;
  let params: BehaviorSubject<{ organizationId: string }>;

  async function render() {
    await TestBed.configureTestingModule({
      imports: [CoveragePageComponent],
      providers: [
        provideRouter([]),
        { provide: GovernanceSdkService, useValue: governanceSdkService },
        { provide: LogService, useValue: logService },
        {
          provide: ActivatedRoute,
          useValue: { params },
        },
        {
          provide: I18nService,
          useValue: new I18nMockService({
            pamCoverageOverview: "Overview",
            pamCoverageSubtitle:
              "Review access rule coverage across shared folders and items, and close any gaps.",
            pamCoverageLoading: "Loading overview",
            pamCoverageGaps: "Coverage gaps",
            pamCoverageGapsDescription:
              "These items are in at least one shared folder without an access rule.",
            pamCoverageSharedFoldersCovered: "Shared folders covered",
            pamCoverageItemsCovered: "Items covered",
            pamCoveragePercent: "__$1__%",
            pamCoverageAcrossSharedFoldersSingular: "Across __$1__ shared folder",
            pamCoverageAcrossSharedFolders: "Across __$1__ shared folders",
            pamCoverageAllItemsCovered: "All items are covered",
            pamCoverageSharedFolderCountSingular: "__$1__ of __$2__ shared folder",
            pamCoverageSharedFolderCount: "__$1__ of __$2__ shared folders",
            pamCoverageItemCountSingular: "__$1__ of __$2__ item",
            pamCoverageItemCount: "__$1__ of __$2__ items",
          }),
        },
      ],
    })
      // Stub the web header, whose account menu and product switcher pull in half the app.
      .overrideComponent(CoveragePageComponent, {
        remove: { imports: [HeaderModule] },
        add: { schemas: [NO_ERRORS_SCHEMA] },
      })
      .compileComponents();

    fixture = TestBed.createComponent(CoveragePageComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  beforeEach(() => {
    governanceSdkService = mock<GovernanceSdkService>();
    logService = mock<LogService>();
    params = new BehaviorSubject({ organizationId: ORGANIZATION_ID });
  });

  const query = (selector: string): HTMLElement | null =>
    fixture.nativeElement.querySelector(`[data-testid="${selector}"]`);
  const queryAll = (selector: string): HTMLElement[] =>
    Array.from(fixture.nativeElement.querySelectorAll(`[data-testid="${selector}"]`));
  const text = (element: Element | null) => element?.textContent?.replace(/\s+/g, " ").trim();
  const tiles = () =>
    queryAll("governance-tile").map((tile) => ({
      label: text(tile.querySelector('[data-testid="governance-tile-label"]')),
      value: text(tile.querySelector('[data-testid="governance-tile-value"]')),
      subLabel: text(tile.querySelector('[data-testid="governance-tile-sub-label"]')),
    }));

  describe("while loading", () => {
    beforeEach(async () => {
      governanceSdkService.getSummary.mockReturnValue(new Promise(() => {}));
      await render();
    });

    it("titles the page Overview, with its subtitle", () => {
      const header = fixture.debugElement.query(By.css("app-header"));

      expect(header.properties["title"]).toBe("Overview");
      expect(header.nativeElement.textContent.trim()).toBe(
        "Review access rule coverage across shared folders and items, and close any gaps.",
      );
    });

    it("reads the summary for the route's organization, once", () => {
      expect(governanceSdkService.getSummary).toHaveBeenCalledTimes(1);
      expect(governanceSdkService.getSummary).toHaveBeenCalledWith(ORGANIZATION_ID);
    });

    it("renders the tile and table placeholders, and no tiles", () => {
      expect(queryAll("coverage-tile-skeleton")).toHaveLength(3);
      expect(query("coverage-table-skeleton-search")).not.toBeNull();
      expect(query("coverage-table-skeleton-export")).not.toBeNull();
      expect(queryAll("governance-tile")).toHaveLength(0);
    });

    it("renders four rows of four columns in the table placeholder", () => {
      const rows = queryAll("coverage-table-skeleton-row");

      expect(rows).toHaveLength(4);
      rows.forEach((row) =>
        expect(row.querySelectorAll('[data-testid="coverage-table-skeleton-cell"]')).toHaveLength(
          4,
        ),
      );
    });

    it("marks the insight section busy, with no text in the skeleton itself", () => {
      const section = query("coverage-section")!;

      expect(section.getAttribute("aria-busy")).toBe("true");
      expect(section.textContent?.trim()).toBe("");
    });

    it("hides every placeholder from assistive technology", () => {
      const placeholders = Array.from(
        query("coverage-section")!.querySelectorAll("bit-skeleton, bit-skeleton-text"),
      );

      expect(placeholders.length).toBeGreaterThan(0);
      placeholders.forEach((placeholder) =>
        expect(placeholder.closest('[aria-hidden="true"]')).not.toBeNull(),
      );
    });

    it("announces the load through a screen-reader-only status", () => {
      const status = query("coverage-loading-status")!;

      expect(status.getAttribute("role")).toBe("status");
      expect(status.classList).toContain("tw-sr-only");
      expect(text(status)).toBe("Loading overview");
    });
  });

  describe("once loaded", () => {
    it("shows the three tiles with the Figma example's numbers, above the table placeholder", async () => {
      governanceSdkService.getSummary.mockResolvedValue(FIGMA_SUMMARY);
      await render();

      expect(tiles()).toEqual([
        { label: "Coverage gaps", value: "2", subLabel: "Across 1 shared folder" },
        { label: "Shared folders covered", value: "33%", subLabel: "1 of 3 shared folders" },
        { label: "Items covered", value: "44%", subLabel: "4 of 9 items" },
      ]);
      expect(text(query("coverage-gaps-heading"))).toBe("Coverage gaps");
      expect(queryAll("coverage-table-skeleton-row")).toHaveLength(4);
      expect(queryAll("coverage-tile-skeleton")).toHaveLength(0);
      expect(query("coverage-section")!.getAttribute("aria-busy")).toBe("false");
      expect(text(query("coverage-loading-status"))).toBe("");
    });

    it("shows the tiles over the table placeholder when nothing is gapped", async () => {
      governanceSdkService.getSummary.mockResolvedValue({
        collections: { total: 3, gated: 3, ungated: 0 },
        items: { total: 9, gated: 9, ungated: 0, gapped: 0 },
        rules: { enabled: 2 },
      });
      await render();

      expect(tiles()[0]).toEqual({
        label: "Coverage gaps",
        value: "0",
        subLabel: "All items are covered",
      });
      expect(tiles()).toHaveLength(3);
      expect(text(query("coverage-gaps-heading"))).toBe("Coverage gaps");
      expect(queryAll("coverage-table-skeleton-row")).toHaveLength(4);
    });

    it.each([
      ["no shared folders and no items", { total: 0, gated: 0, ungated: 0 }, 0],
      ["no shared folders", { total: 0, gated: 0, ungated: 0 }, 9],
      ["no items", { total: 3, gated: 1, ungated: 2 }, 0],
    ])("shows no tiles and no heading with %s", async (_name, collections, itemTotal) => {
      governanceSdkService.getSummary.mockResolvedValue({
        collections,
        items: { total: itemTotal, gated: 0, ungated: itemTotal, gapped: 0 },
        rules: { enabled: 3 },
      });
      await render();

      expect(queryAll("governance-tile")).toHaveLength(0);
      expect(query("governance-coverage-summary")).toBeNull();
      expect(query("coverage-gaps-heading")).toBeNull();
      expect(queryAll("coverage-table-skeleton-row")).toHaveLength(4);
    });

    it("renders no tiles, heading or table area when no rule is enabled", async () => {
      governanceSdkService.getSummary.mockResolvedValue({
        ...FIGMA_SUMMARY,
        rules: { enabled: 0 },
      });
      await render();

      expect(queryAll("governance-tile")).toHaveLength(0);
      expect(query("coverage-gaps-heading")).toBeNull();
      expect(queryAll("coverage-table-skeleton-row")).toHaveLength(0);
      expect(query("coverage-section")!.children).toHaveLength(0);
    });
  });

  it("renders no tiles, heading or table area when the read fails", async () => {
    const error = new Error("403");
    governanceSdkService.getSummary.mockRejectedValue(error);
    await render();

    // The failure is reported, not swallowed
    expect(logService.error).toHaveBeenCalledWith(error);
    expect(queryAll("governance-tile")).toHaveLength(0);
    expect(query("coverage-gaps-heading")).toBeNull();
    expect(queryAll("coverage-table-skeleton-row")).toHaveLength(0);
    expect(query("coverage-section")!.children).toHaveLength(0);
    expect(query("coverage-section")!.getAttribute("aria-busy")).toBe("false");
  });

  it("ignores a response a route change has superseded", async () => {
    const first = deferred<GovernanceSummary>();
    const second = deferred<GovernanceSummary>();
    governanceSdkService.getSummary
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    await render();

    params.next({ organizationId: OTHER_ORGANIZATION_ID });
    second.resolve({ ...FIGMA_SUMMARY, rules: { enabled: 0 } });
    await fixture.whenStable();
    first.resolve(FIGMA_SUMMARY);
    await first.promise;
    await fixture.whenStable();
    fixture.detectChanges();

    expect(governanceSdkService.getSummary).toHaveBeenCalledTimes(2);
    expect(governanceSdkService.getSummary).toHaveBeenLastCalledWith(OTHER_ORGANIZATION_ID);
    expect(queryAll("governance-tile")).toHaveLength(0);
    expect(query("coverage-gaps-heading")).toBeNull();
  });

  it("drops the previous organization's tiles and shows the loading state while the next one loads", async () => {
    governanceSdkService.getSummary
      .mockResolvedValueOnce(FIGMA_SUMMARY)
      .mockReturnValueOnce(new Promise(() => {}));
    await render();
    expect(queryAll("governance-tile")).toHaveLength(3);

    params.next({ organizationId: OTHER_ORGANIZATION_ID });
    await fixture.whenStable();
    fixture.detectChanges();

    expect(queryAll("governance-tile")).toHaveLength(0);
    expect(query("coverage-gaps-heading")).toBeNull();
    expect(query("coverage-section")!.getAttribute("aria-busy")).toBe("true");
    expect(text(query("coverage-loading-status"))).toBeTruthy();
  });

  it("reads the summary once when the route re-emits the same organization", async () => {
    governanceSdkService.getSummary.mockResolvedValue(FIGMA_SUMMARY);
    await render();

    params.next({ organizationId: ORGANIZATION_ID });
    await fixture.whenStable();
    fixture.detectChanges();

    expect(governanceSdkService.getSummary).toHaveBeenCalledTimes(1);
    expect(queryAll("governance-tile")).toHaveLength(3);
  });
});
