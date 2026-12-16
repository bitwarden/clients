import { NO_ERRORS_SCHEMA } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { provideRouter, Router } from "@angular/router";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { UserId } from "@bitwarden/common/types/guid";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import { I18nPipe } from "@bitwarden/ui-common";

import { WebPremiumUpgradeNudgeService } from "../../../billing/services/web-premium-upgrade-nudge.service";
import { ReportsSharedModule } from "../shared/reports-shared.module";

import { ReportsHomeComponent } from "./reports-home.component";

describe("ReportsHomeComponent", () => {
  let fixture: ComponentFixture<ReportsHomeComponent>;
  let flag$: BehaviorSubject<boolean>;
  let premium$: BehaviorSubject<boolean>;
  let passkeyReportEnabled: boolean;
  let webPremiumUpgradeNudgeService: MockProxy<WebPremiumUpgradeNudgeService>;

  /** Each card's link, keyed by href, with its button label or null when it has none. */
  const cards = () =>
    Object.fromEntries(
      [...fixture.nativeElement.querySelectorAll("app-report-card")].map((card: HTMLElement) => [
        card.querySelector("a[href]").getAttribute("href"),
        card
          .querySelector("[bitButton]")
          ?.textContent.trim()
          .match(/^(Upgrade now|Run report)/)?.[1] ?? null,
      ]),
    );

  const reportsWith = (premium: string | null, breach: string | null) => ({
    "/exposed-passwords-report": premium,
    "/reused-passwords-report": premium,
    "/weak-passwords-report": premium,
    "/unsecured-websites-report": premium,
    "/inactive-two-factor-report": premium,
    "/breach-report": breach,
  });

  async function render() {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  beforeEach(async () => {
    flag$ = new BehaviorSubject(false);
    premium$ = new BehaviorSubject(false);
    passkeyReportEnabled = false;
    webPremiumUpgradeNudgeService = mock<WebPremiumUpgradeNudgeService>();
    const configService = mock<ConfigService>();
    configService.getFeatureFlag$.mockImplementation((key: FeatureFlag) =>
      key === FeatureFlag.PM42214_FeatureBasedUpgradePaths ? flag$ : of(passkeyReportEnabled),
    );
    configService.getFeatureFlag.mockImplementation(async (key: FeatureFlag) =>
      key === FeatureFlag.PM42214_FeatureBasedUpgradePaths ? flag$.value : passkeyReportEnabled,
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
        { provide: WebPremiumUpgradeNudgeService, useValue: webPremiumUpgradeNudgeService },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();

    fixture = TestBed.createComponent(ReportsHomeComponent);
  });

  it("shows no report card buttons when the feature-based upgrade paths flag is off", async () => {
    await render();

    expect(cards()).toEqual(reportsWith(null, null));
    expect(fixture.nativeElement.querySelector("bit-container app-report-list")).not.toBeNull();
  });

  it("shows Upgrade now on the premium reports and Run report on Data breach when the flag is on", async () => {
    flag$.next(true);
    await render();

    expect(cards()).toEqual(reportsWith("Upgrade now", "Run report"));
    expect(fixture.nativeElement.querySelector("bit-container")).toBeNull();
    expect(fixture.nativeElement.querySelector(".tw-max-w-7xl > app-report-list")).not.toBeNull();
  });

  it("opens Premium checkout, not the report, from a premium card's Upgrade now with the flag on", async () => {
    flag$.next(true);
    await render();
    const router = TestBed.inject(Router);
    const navigate = jest.spyOn(router, "navigateByUrl");

    fixture.nativeElement.querySelector("app-report-card button[bitButton]").click();
    await render();

    expect(webPremiumUpgradeNudgeService.openPremiumCheckout).toHaveBeenCalledTimes(1);
    expect(navigate).not.toHaveBeenCalled();
  });

  it("switches every card to Run report when the user upgrades on the page with the flag on", async () => {
    flag$.next(true);
    await render();

    premium$.next(true);
    await render();

    expect(cards()).toEqual(reportsWith("Run report", "Run report"));
  });

  it("shows the passkey report as a premium report when the passkey report flag is on", async () => {
    passkeyReportEnabled = true;
    flag$.next(true);
    await render();
    expect(cards()["/passkey-report"]).toBe("Upgrade now");

    premium$.next(true);
    await render();
    expect(cards()["/passkey-report"]).toBe("Run report");
  });

  it("updates the existing cards instead of re-creating them when the user upgrades with the flag on", async () => {
    flag$.next(true);
    await render();
    const firstCard = fixture.nativeElement.querySelector("app-report-card");

    premium$.next(true);
    await render();

    expect(fixture.nativeElement.querySelector("app-report-card")).toBe(firstCard);
  });

  it("follows Premium changes when the flag turns on after the page opens", async () => {
    await render();

    flag$.next(true);
    await render();
    premium$.next(true);
    await render();

    expect(cards()).toEqual(reportsWith("Run report", "Run report"));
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
