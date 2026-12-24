import { NO_ERRORS_SCHEMA } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { I18nMockService } from "@bitwarden/components";
import { HeaderModule } from "@bitwarden/web-vault/app/layouts/header/header.module";

import { CoveragePageComponent } from "./coverage-page.component";

describe("CoveragePageComponent", () => {
  let fixture: ComponentFixture<CoveragePageComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CoveragePageComponent],
      providers: [
        {
          provide: I18nService,
          useValue: new I18nMockService({
            pamCoverageInsights: "Coverage insights",
            pamCoverageSubtitle:
              "Review access rule coverage across shared folders and items, and close any gaps.",
            pamCoverageLoading: "Loading coverage insights",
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
  });

  const query = (selector: string): HTMLElement =>
    fixture.nativeElement.querySelector(`[data-testid="${selector}"]`);
  const queryAll = (selector: string): HTMLElement[] =>
    Array.from(fixture.nativeElement.querySelectorAll(`[data-testid="${selector}"]`));

  it("titles the page Coverage insights, with its subtitle", () => {
    const header = fixture.debugElement.query(By.css("app-header"));

    expect(header.properties["title"]).toBe("Coverage insights");
    expect(header.nativeElement.textContent.trim()).toBe(
      "Review access rule coverage across shared folders and items, and close any gaps.",
    );
  });

  it("renders three tile placeholders", () => {
    expect(queryAll("coverage-tile-skeleton")).toHaveLength(3);
  });

  it("renders the table placeholder's search and export blocks", () => {
    expect(query("coverage-table-skeleton-search")).not.toBeNull();
    expect(query("coverage-table-skeleton-export")).not.toBeNull();
  });

  it("renders four rows of four columns in the table placeholder", () => {
    const rows = queryAll("coverage-table-skeleton-row");

    expect(rows).toHaveLength(4);
    rows.forEach((row) =>
      expect(row.querySelectorAll('[data-testid="coverage-table-skeleton-cell"]')).toHaveLength(4),
    );
  });

  it("marks the insight section busy", () => {
    expect(query("coverage-section").getAttribute("aria-busy")).toBe("true");
  });

  it("puts no text in the skeleton itself", () => {
    expect(query("coverage-section").textContent?.trim()).toBe("");
  });

  it("hides every placeholder from assistive technology", () => {
    const section = query("coverage-section");
    const placeholders = Array.from(section.querySelectorAll("bit-skeleton, bit-skeleton-text"));

    expect(placeholders.length).toBeGreaterThan(0);
    placeholders.forEach((placeholder) =>
      expect(placeholder.closest('[aria-hidden="true"]')).not.toBeNull(),
    );
  });

  it("announces the load through a screen-reader-only status", () => {
    const status = query("coverage-loading-status");

    expect(status.getAttribute("role")).toBe("status");
    expect(status.classList).toContain("tw-sr-only");
    expect(status.textContent?.trim()).toBe("Loading coverage insights");
  });
});
