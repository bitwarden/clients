import { ComponentFixture, TestBed } from "@angular/core/testing";
import { provideRouter } from "@angular/router";
import { mock } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { UserId } from "@bitwarden/common/types/guid";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import { I18nMockService } from "@bitwarden/components";

import { ReportVariant } from "../models/report-variant";
import { ReportsSharedModule } from "../reports-shared.module";

import { ReportCardComponent } from "./report-card.component";

describe("ReportCardComponent", () => {
  let fixture: ComponentFixture<ReportCardComponent>;
  let flag$: BehaviorSubject<boolean>;

  const links = () =>
    [...fixture.nativeElement.querySelectorAll("a")].map((a: HTMLAnchorElement) => ({
      href: a.getAttribute("href"),
      text: a.textContent.replace(/\s+/g, " ").trim(),
    }));

  async function render(variant: ReportVariant) {
    fixture.componentInstance.title = "Weak passwords";
    fixture.componentInstance.description = "Description";
    fixture.componentInstance.route = "/reports/weak-passwords-report";
    fixture.componentInstance.variant = variant;
    fixture.detectChanges();
    await fixture.whenStable();
  }

  beforeEach(async () => {
    flag$ = new BehaviorSubject(false);
    const configService = mock<ConfigService>();
    configService.getFeatureFlag$.mockImplementation((key: FeatureFlag) =>
      key === FeatureFlag.PM42214_FeatureBasedUpgradePaths ? flag$ : of(false),
    );
    const billingAccountProfileStateService = mock<BillingAccountProfileStateService>();
    billingAccountProfileStateService.hasPremiumFromAnySource$.mockReturnValue(of(false));

    await TestBed.configureTestingModule({
      imports: [ReportsSharedModule],
      providers: [
        provideRouter([]),
        {
          provide: I18nService,
          useValue: new I18nMockService({
            upgradeNow: "Upgrade now",
            reportsRunReport: "Run report",
            premium: "Premium",
            upgrade: "Upgrade",
          }),
        },
        { provide: ConfigService, useValue: configService },
        {
          provide: AccountService,
          useValue: { activeAccount$: of({ id: "user-id" as UserId } as Account) },
        },
        { provide: BillingAccountProfileStateService, useValue: billingAccountProfileStateService },
        { provide: PremiumUpgradePromptService, useValue: mock<PremiumUpgradePromptService>() },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ReportCardComponent);
  });

  describe("when the feature-based upgrade paths flag is off", () => {
    it("renders the whole card as the only link, with no button label", async () => {
      await render(ReportVariant.RequiresPremium);

      expect(links()).toEqual([
        {
          href: "/reports/weak-passwords-report",
          text: expect.not.stringMatching(/Upgrade now|Run report/),
        },
      ]);
    });
  });

  describe("when the feature-based upgrade paths flag is on", () => {
    beforeEach(() => {
      flag$.next(true);
    });

    it("links a premium report through an Upgrade now button named with the report title", async () => {
      await render(ReportVariant.RequiresPremium);

      expect(links()).toEqual([
        { href: "/reports/weak-passwords-report", text: "Upgrade now Weak passwords" },
      ]);
    });

    it("links an organization report that needs an upgrade through an Upgrade now button", async () => {
      await render(ReportVariant.RequiresUpgrade);

      expect(links()).toEqual([
        { href: "/reports/weak-passwords-report", text: "Upgrade now Weak passwords" },
      ]);
    });

    it("links an available report through a Run report button", async () => {
      await render(ReportVariant.Enabled);

      expect(links()).toEqual([
        { href: "/reports/weak-passwords-report", text: "Run report Weak passwords" },
      ]);
    });
  });
});
