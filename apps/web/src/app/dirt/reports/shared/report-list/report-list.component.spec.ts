import { TestBed } from "@angular/core/testing";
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
  it("keeps the whole-card link when featureBasedUpgradePaths is not set", async () => {
    const configService = mock<ConfigService>();
    configService.getFeatureFlag$.mockReturnValue(of(true));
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
            title: "Weak passwords",
            description: "Description",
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

    const fixture = TestBed.createComponent(ReportListComponent);
    fixture.componentRef.setInput("reports", [
      {
        title: "title",
        description: "description",
        route: "/reports/weak-passwords-report",
        icon: undefined,
        variant: ReportVariant.RequiresUpgrade,
      },
    ]);
    fixture.detectChanges();
    await fixture.whenStable();

    expect(fixture.nativeElement.querySelector("a[bitButton]")).toBeNull();
  });
});
