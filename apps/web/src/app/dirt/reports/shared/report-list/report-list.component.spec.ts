import { ComponentFixture, TestBed } from "@angular/core/testing";
import { provideRouter } from "@angular/router";
import { mock } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { I18nMockService } from "@bitwarden/components";

import { WebPremiumUpgradeNudgeService } from "../../../../billing/services/web-premium-upgrade-nudge.service";
import { ReportVariant } from "../models/report-variant";
import { ReportsSharedModule } from "../reports-shared.module";

import { ReportListComponent } from "./report-list.component";

describe("ReportListComponent", () => {
  let fixture: ComponentFixture<ReportListComponent>;

  const grid = (): HTMLElement => fixture.nativeElement.querySelector("div");

  async function render(layout?: "personal" | "organization") {
    fixture.componentRef.setInput("reports", [
      {
        title: "title",
        description: "description",
        route: "/reports/weak-passwords-report",
        icon: undefined,
        variant: ReportVariant.Enabled,
      },
    ]);
    if (layout) {
      fixture.componentRef.setInput("layout", layout);
    }
    fixture.detectChanges();
    await fixture.whenStable();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ReportsSharedModule],
      providers: [
        provideRouter([]),
        {
          provide: I18nService,
          useValue: new I18nMockService({
            reportsRunReport: "Run report",
            title: "Weak passwords",
            description: "Description",
          }),
        },
        { provide: WebPremiumUpgradeNudgeService, useValue: mock<WebPremiumUpgradeNudgeService>() },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ReportListComponent);
  });

  it("renders whole-card links capped by the grid without a layout", async () => {
    await render();

    const link = fixture.nativeElement.querySelector('a[href="/reports/weak-passwords-report"]');
    expect(link).not.toBeNull();
    expect(link.hasAttribute("bitButton")).toBe(false);
    expect(grid().classList).toContain("[&_a]:tw-max-w-none");
  });

  it("renders button links without the grid cap in the personal layout", async () => {
    await render("personal");

    expect(fixture.nativeElement.querySelector("a[bitButton]")).not.toBeNull();
    expect(grid().classList).not.toContain("[&_a]:tw-max-w-none");
  });
});
