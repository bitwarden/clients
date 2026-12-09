import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { mock, MockProxy } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";

import {
  BillingEnvironment,
  DesktopPremiumBillingService,
  PremiumState,
} from "./premium-billing.service";
import {
  BillingServiceHarness,
  createBillingServiceHarness,
  createI18nStub,
  subscriptionResponse,
} from "./premium-billing.spec-helpers";
import { SettingsPremiumBillingPremiumComponent } from "./settings-premium-billing-premium.component";

describe("SettingsPremiumBillingPremiumComponent", () => {
  let fixture: ComponentFixture<SettingsPremiumBillingPremiumComponent>;
  let harness: BillingServiceHarness;
  let premiumUpgradePromptService: MockProxy<PremiumUpgradePromptService>;
  let logService: MockProxy<LogService>;

  async function setup(
    state: Partial<PremiumState>,
    options: { storeBuild?: boolean; selfHost?: boolean; environment?: BillingEnvironment } = {},
  ) {
    harness = createBillingServiceHarness(state, options);
    premiumUpgradePromptService = mock<PremiumUpgradePromptService>();
    logService = mock<LogService>();

    await TestBed.configureTestingModule({
      imports: [SettingsPremiumBillingPremiumComponent],
      providers: [
        { provide: DesktopPremiumBillingService, useValue: harness.service },
        { provide: PremiumUpgradePromptService, useValue: premiumUpgradePromptService },
        { provide: LogService, useValue: logService },
        { provide: I18nService, useValue: createI18nStub() },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SettingsPremiumBillingPremiumComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const query = (selector: string) => fixture.debugElement.query(By.css(selector));
  const text = (selector: string) => query(selector)?.nativeElement.textContent.trim();

  it("renders the status row in a labelled group without a repeated section header", async () => {
    await setup({});

    const group = query("[role=group]");
    expect(group.attributes["aria-label"]).toBe("settingsNavPlanVfo1");
    expect(query("#settings-premium-billing-premium-header")).toBeNull();
    expect(query("#settings-row-premiumStatus")).toBeTruthy();
    expect(fixture.componentInstance.available()).toBe(true);
  });

  it("is not available until premium state is known", async () => {
    await setup({});
    harness.premiumState$.next(undefined);
    fixture.detectChanges();

    expect(fixture.componentInstance.available()).toBe(false);
    expect(query("[role=group]")).toBeNull();
  });

  it("offers an upgrade to free cloud users and opens the shared upgrade prompt", async () => {
    await setup({});

    expect(text("[data-testid=premium-status-badge]")).toBe("premiumNotActiveVfo1");
    expect(query("#settings-row-upgradePremium")).toBeTruthy();

    query("#settings-premium-billing-premium_button_upgrade").nativeElement.click();
    expect(premiumUpgradePromptService.promptForPremium).toHaveBeenCalled();
  });

  it("hides the upgrade in Mac App Store and Microsoft Store builds", async () => {
    await setup({}, { storeBuild: true });

    expect(query("#settings-row-premiumStatus")).toBeTruthy();
    expect(query("#settings-row-upgradePremium")).toBeNull();
  });

  it("hides the upgrade on self-hosted servers", async () => {
    await setup({}, { selfHost: true });

    expect(query("#settings-row-upgradePremium")).toBeNull();
  });

  it("shows premium provided by an organization without an upgrade or a subscription call", async () => {
    await setup({ fromOrganization: true });

    expect(text("[data-testid=premium-status-badge]")).toBe("active");
    expect(text("[data-testid=premium-status-detail]")).toBe("premiumFromOrganizationVfo1");
    expect(query("#settings-row-upgradePremium")).toBeNull();
    expect(harness.service.getSubscription).not.toHaveBeenCalled();
  });

  it("shows the next charge amount and date for personal premium", async () => {
    await setup({ personal: true });
    harness.service.getSubscription.mockResolvedValue(
      subscriptionResponse({
        UpcomingInvoice: { Date: "2027-01-15T00:00:00Z", Amount: 10 },
        Subscription: { Status: "active" },
      }),
    );
    harness.subscriptionVersion$.next(1);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(text("[data-testid=premium-status-detail]")).toMatch(
      /^premiumNextChargeVfo1 \$10\.00 January 1[45], 2027$/,
    );
  });

  it("shows when a pending cancellation ends", async () => {
    await setup({ personal: true });
    harness.service.getSubscription.mockResolvedValue(
      subscriptionResponse({
        Subscription: {
          Status: "active",
          CancelAtEndDate: true,
          PeriodEndDate: "2027-03-10T12:00:00Z",
        },
      }),
    );
    harness.subscriptionVersion$.next(1);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(text("[data-testid=premium-status-detail]")).toContain("premiumEndsOnVfo1");
  });

  it("shows an error state when the subscription cannot be loaded", async () => {
    await setup({ personal: true });
    harness.service.getSubscription.mockRejectedValue(new Error("boom"));
    harness.subscriptionVersion$.next(1);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(text("[data-testid=premium-status-detail]")).toBe("premiumDetailsUnavailableVfo1");
    expect(logService.error).toHaveBeenCalled();
  });

  it("does not repeat the failure text or log on self-hosted servers, where the License card owns it", async () => {
    await setup({ personal: true }, { selfHost: true });
    harness.service.getSubscription.mockRejectedValue(new Error("boom"));
    harness.subscriptionVersion$.next(1);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(text("[data-testid=premium-status-detail]")).toBe("premiumPersonalDescVfo1");
    expect(logService.error).not.toHaveBeenCalled();
  });

  it("makes no billing request and shows a neutral state for an unknown environment", async () => {
    await setup({ personal: true }, { environment: BillingEnvironment.Unknown });

    expect(harness.service.getSubscription).not.toHaveBeenCalled();
    expect(text("[data-testid=premium-status-detail]")).toBe("premiumPersonalDescVfo1");
    expect(query("#settings-row-upgradePremium")).toBeNull();
    expect(logService.error).not.toHaveBeenCalled();
  });

  it("offers the upgrade only on cloud", async () => {
    await setup({});
    expect(query("#settings-row-upgradePremium")).toBeTruthy();
  });
});
