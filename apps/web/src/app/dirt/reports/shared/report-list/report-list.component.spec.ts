import { ComponentFixture, TestBed } from "@angular/core/testing";
import { provideRouter } from "@angular/router";
import { mock } from "jest-mock-extended";
import { of } from "rxjs";

import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { UserId } from "@bitwarden/common/types/guid";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import { I18nMockService } from "@bitwarden/components";

import { ReportVariant } from "../models/report-variant";
import { ReportsSharedModule } from "../reports-shared.module";

import { ReportListComponent } from "./report-list.component";

describe("ReportListComponent", () => {
  let fixture: ComponentFixture<ReportListComponent>;

  const grid = (): HTMLElement => fixture.nativeElement.querySelector("div");

  async function render(
    layout?: "personal" | "organization",
    variant: ReportVariant = ReportVariant.Enabled,
  ) {
    fixture.componentRef.setInput("reports", [
      {
        title: "title",
        description: "description",
        route: "/reports/weak-passwords-report",
        icon: undefined,
        variant,
      },
    ]);
    if (layout) {
      fixture.componentRef.setInput("layout", layout);
    }
    fixture.detectChanges();
    await fixture.whenStable();
  }

  beforeEach(async () => {
    const configService = mock<ConfigService>();
    configService.getFeatureFlag$.mockReturnValue(of(true));

    await TestBed.configureTestingModule({
      imports: [ReportsSharedModule],
      providers: [
        provideRouter([]),
        {
          provide: I18nService,
          useValue: new I18nMockService({
            reportsRunReport: "Run report",
            upgradeNow: "Upgrade now",
            premium: "Premium",
            title: "Weak passwords",
            description: "Description",
          }),
        },
        {
          provide: AccountService,
          useValue: { activeAccount$: of({ id: "user-id" as UserId } as Account) },
        },
        {
          provide: BillingAccountProfileStateService,
          useValue: mock<BillingAccountProfileStateService>({
            hasPremiumFromAnySource$: () => of(false),
          }),
        },
        { provide: PremiumUpgradePromptService, useValue: mock<PremiumUpgradePromptService>() },
        { provide: ConfigService, useValue: configService },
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

  it("forwards a premium card's upgrade in the personal layout", async () => {
    await render("personal", ReportVariant.RequiresPremium);
    const upgrade = jest.fn();
    fixture.componentInstance.upgrade.subscribe(upgrade);

    fixture.nativeElement.querySelector("button[bitButton]").click();

    expect(upgrade).toHaveBeenCalledTimes(1);
  });
});
