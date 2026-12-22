import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, Observable, of, throwError } from "rxjs";

import { PremiumTrialEndPromptService } from "@bitwarden/angular/billing/components/premium-trial";
import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import {
  BillingAccountProfileStateService,
  PremiumTrial,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { SubscriptionPricingServiceAbstraction } from "@bitwarden/common/billing/abstractions/subscription-pricing.service.abstraction";
import {
  PersonalSubscriptionPricingTier,
  PersonalSubscriptionPricingTierIds,
  SubscriptionCadenceIds,
} from "@bitwarden/common/billing/types/subscription-pricing-tier";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";

import { DesktopPremiumTrialCardComponent } from "./desktop-premium-trial-card.component";

describe("DesktopPremiumTrialCardComponent", () => {
  let fixture: ComponentFixture<DesktopPremiumTrialCardComponent>;
  let trial$: BehaviorSubject<PremiumTrial | null>;
  let chipVisible$: BehaviorSubject<boolean>;
  let premiumUpgradePromptService: MockProxy<PremiumUpgradePromptService>;
  let subscriptionPricingService: MockProxy<SubscriptionPricingServiceAbstraction>;

  const endDate = new Date("2027-01-31T08:30:00.000Z");
  const activeTrial = (daysRemaining: number): PremiumTrial => ({
    endDate,
    status: PremiumTrialStatus.Active,
    daysRemaining,
    lengthDays: 30,
  });
  const endedTrial: PremiumTrial = {
    endDate,
    status: PremiumTrialStatus.Ended,
    daysRemaining: 0,
    lengthDays: 30,
  };

  const text = (testId: string) =>
    fixture.debugElement
      .query(By.css(`[data-testid="${testId}"]`))
      ?.nativeElement.textContent.trim();
  const card = () => fixture.debugElement.query(By.css('[data-testid="premium-trial-card"]'));

  async function render(
    pricing$: Observable<PersonalSubscriptionPricingTier> = of(premiumTier(19.8)),
  ) {
    const accountService = mock<AccountService>();
    accountService.activeAccount$ = of({ id: "user-1" } as Account);

    const billingAccountProfileStateService = mock<BillingAccountProfileStateService>();
    billingAccountProfileStateService.premiumTrial$.mockReturnValue(trial$);

    const premiumTrialEndPromptService = mock<PremiumTrialEndPromptService>();
    premiumTrialEndPromptService.chipVisible$.mockReturnValue(chipVisible$);

    subscriptionPricingService = mock<SubscriptionPricingServiceAbstraction>();
    subscriptionPricingService.getPremiumSubscriptionPricingTier$.mockReturnValue(pricing$);

    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string, ...args: unknown[]) => [key, ...args].join("|"));

    premiumUpgradePromptService = mock<PremiumUpgradePromptService>();

    await TestBed.configureTestingModule({
      imports: [DesktopPremiumTrialCardComponent],
      providers: [
        { provide: AccountService, useValue: accountService },
        {
          provide: BillingAccountProfileStateService,
          useValue: billingAccountProfileStateService,
        },
        { provide: PremiumTrialEndPromptService, useValue: premiumTrialEndPromptService },
        { provide: SubscriptionPricingServiceAbstraction, useValue: subscriptionPricingService },
        { provide: I18nService, useValue: i18nService },
        { provide: PremiumUpgradePromptService, useValue: premiumUpgradePromptService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(DesktopPremiumTrialCardComponent);
    fixture.detectChanges();
  }

  const premiumTier = (annualPrice: number): PersonalSubscriptionPricingTier => ({
    id: PersonalSubscriptionPricingTierIds.Premium,
    name: "Premium",
    description: "",
    availableCadences: [SubscriptionCadenceIds.Annually],
    passwordManager: {
      type: "standalone",
      annualPrice,
      annualPricePerAdditionalStorageGB: 4,
      providedStorageGB: 1,
      features: [],
    },
  });

  beforeEach(() => {
    trial$ = new BehaviorSubject<PremiumTrial | null>(activeTrial(25));
    chipVisible$ = new BehaviorSubject(true);
  });

  it("shows the days left and the monthly price", async () => {
    await render();

    expect(text("premium-trial-card-title")).toBe("premiumTrialCardDaysLeft|25");
    expect(text("premium-trial-card-body")).toBe("premiumTrialCardBody|$1.65");
    expect(fixture.nativeElement.classList).not.toContain("tw-hidden");
  });

  it("says one day is left in its own wording", async () => {
    trial$.next(activeTrial(1));
    await render();

    expect(text("premium-trial-card-title")).toBe("premiumTrialCardOneDayLeft");
  });

  it("uses the plural wording with two days left", async () => {
    trial$.next(activeTrial(2));
    await render();

    expect(text("premium-trial-card-title")).toBe("premiumTrialCardDaysLeft|2");
  });

  it("says the trial has ended once it has", async () => {
    trial$.next(endedTrial);
    await render();

    expect(text("premium-trial-card-title")).toBe("premiumTrialCardEnded");
  });

  it("leaves the price out when it cannot be loaded", async () => {
    await render(throwError(() => new Error("no pricing")));

    expect(text("premium-trial-card-body")).toBe("premiumTrialCardBodyNoPrice");
  });

  it("opens the upgrade prompt when Keep Premium is selected", async () => {
    await render();

    fixture.debugElement
      .query(By.css('[data-testid="premium-trial-card-keep-premium"]'))
      .nativeElement.click();
    await fixture.whenStable();

    expect(premiumUpgradePromptService.promptForPremium).toHaveBeenCalledTimes(1);
    expect(TestBed.inject(PremiumTrialEndPromptService).openTrialEnded).not.toHaveBeenCalled();
  });

  it("reopens the trial-ended choice when Keep Premium is selected after the trial has ended", async () => {
    trial$.next(endedTrial);
    await render();

    fixture.debugElement
      .query(By.css('[data-testid="premium-trial-card-keep-premium"]'))
      .nativeElement.click();
    await fixture.whenStable();

    expect(TestBed.inject(PremiumTrialEndPromptService).openTrialEnded).toHaveBeenCalledWith(
      "user-1",
    );
    expect(premiumUpgradePromptService.promptForPremium).not.toHaveBeenCalled();
  });

  it("renders nothing once the ended trial's card is no longer shown", async () => {
    trial$.next(endedTrial);
    chipVisible$.next(false);
    await render();

    expect(card()).toBeNull();
    expect(fixture.nativeElement.classList).toContain("tw-hidden");
  });

  it("does not read pricing while the card is not shown", async () => {
    trial$.next(endedTrial);
    chipVisible$.next(false);
    await render();

    expect(subscriptionPricingService.getPremiumSubscriptionPricingTier$).not.toHaveBeenCalled();
  });

  it("renders nothing for a user with no trial", async () => {
    trial$.next(null);
    chipVisible$.next(false);
    await render();

    expect(card()).toBeNull();
    expect(fixture.nativeElement.classList).toContain("tw-hidden");
  });
});
