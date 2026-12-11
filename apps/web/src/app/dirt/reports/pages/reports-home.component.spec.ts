import { NO_ERRORS_SCHEMA } from "@angular/core";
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
import { I18nPipe } from "@bitwarden/ui-common";

import { ReportsSharedModule } from "../shared/reports-shared.module";

import { ReportsHomeComponent } from "./reports-home.component";

describe("ReportsHomeComponent", () => {
  let fixture: ComponentFixture<ReportsHomeComponent>;
  let flag$: BehaviorSubject<boolean>;
  let premium$: BehaviorSubject<boolean>;

  const buttonLabels = () =>
    [...fixture.nativeElement.querySelectorAll("app-report-card a")]
      .map((a: HTMLAnchorElement) => a.textContent.trim().match(/^(Upgrade now|Run report)/)?.[1])
      .filter(Boolean);

  async function render() {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  beforeEach(async () => {
    flag$ = new BehaviorSubject(false);
    premium$ = new BehaviorSubject(false);
    const configService = mock<ConfigService>();
    configService.getFeatureFlag$.mockImplementation((key: FeatureFlag) =>
      key === FeatureFlag.PM42214_FeatureBasedUpgradePaths ? flag$ : of(false),
    );
    configService.getFeatureFlag.mockImplementation(async (key: FeatureFlag) =>
      key === FeatureFlag.PM42214_FeatureBasedUpgradePaths ? flag$.value : false,
    );
    const billingAccountProfileStateService = mock<BillingAccountProfileStateService>();
    billingAccountProfileStateService.hasPremiumFromAnySource$.mockReturnValue(premium$);
    const labels: Record<string, string> = {
      upgradeNow: "Upgrade now",
      reportsRunReport: "Run report",
    };
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => labels[key] ?? key);

    await TestBed.configureTestingModule({
      declarations: [ReportsHomeComponent],
      imports: [ReportsSharedModule, I18nPipe],
      providers: [
        provideRouter([]),
        { provide: I18nService, useValue: i18nService },
        { provide: ConfigService, useValue: configService },
        {
          provide: AccountService,
          useValue: { activeAccount$: of({ id: "user-id" as UserId } as Account) },
        },
        { provide: BillingAccountProfileStateService, useValue: billingAccountProfileStateService },
        { provide: PremiumUpgradePromptService, useValue: mock<PremiumUpgradePromptService>() },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();

    fixture = TestBed.createComponent(ReportsHomeComponent);
  });

  it("shows no report card buttons when the feature-based upgrade paths flag is off", async () => {
    await render();

    expect(buttonLabels()).toEqual([]);
  });

  it("shows Upgrade now on the premium reports and Run report on Data breach when the flag is on", async () => {
    flag$.next(true);
    await render();

    expect(buttonLabels()).toEqual([
      "Upgrade now",
      "Upgrade now",
      "Upgrade now",
      "Upgrade now",
      "Upgrade now",
      "Run report",
    ]);
  });

  it("switches every card to Run report when the user upgrades on the page with the flag on", async () => {
    flag$.next(true);
    await render();

    premium$.next(true);
    await render();

    expect(buttonLabels()).toEqual([
      "Run report",
      "Run report",
      "Run report",
      "Run report",
      "Run report",
      "Run report",
    ]);
  });

  it("keeps the cards it first rendered when the user upgrades on the page with the flag off", async () => {
    await render();
    const lockedCards = () => fixture.nativeElement.querySelectorAll(".tw-grayscale").length;
    const before = lockedCards();

    premium$.next(true);
    await render();

    expect(before).toBeGreaterThan(0);
    expect(lockedCards()).toBe(before);
  });
});
