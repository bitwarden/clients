import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { provideRouter } from "@angular/router";
import { mock } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { PremiumTrialEndPromptService } from "@bitwarden/angular/billing/components/premium-trial";
import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import {
  BillingAccountProfileStateService,
  PremiumTrial,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { WebPremiumTrialPillComponent } from "./web-premium-trial-pill.component";

describe("WebPremiumTrialPillComponent", () => {
  let fixture: ComponentFixture<WebPremiumTrialPillComponent>;
  let trial$: BehaviorSubject<PremiumTrial | null>;
  let chipVisible$: BehaviorSubject<boolean>;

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

  const pill = () => fixture.debugElement.query(By.css('[data-testid="premium-trial-pill"]'));

  async function render() {
    const accountService = mock<AccountService>();
    accountService.activeAccount$ = of({ id: "user-1" } as Account);

    const billingAccountProfileStateService = mock<BillingAccountProfileStateService>();
    billingAccountProfileStateService.premiumTrial$.mockReturnValue(trial$);

    const premiumTrialEndPromptService = mock<PremiumTrialEndPromptService>();
    premiumTrialEndPromptService.chipVisible$.mockReturnValue(chipVisible$);

    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string, ...args: unknown[]) => [key, ...args].join("|"));

    await TestBed.configureTestingModule({
      imports: [WebPremiumTrialPillComponent],
      providers: [
        provideRouter([]),
        { provide: AccountService, useValue: accountService },
        {
          provide: BillingAccountProfileStateService,
          useValue: billingAccountProfileStateService,
        },
        { provide: PremiumTrialEndPromptService, useValue: premiumTrialEndPromptService },
        { provide: I18nService, useValue: i18nService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(WebPremiumTrialPillComponent);
    fixture.detectChanges();
  }

  beforeEach(() => {
    trial$ = new BehaviorSubject<PremiumTrial | null>(activeTrial(25));
    chipVisible$ = new BehaviorSubject(true);
  });

  it("shows the days left", async () => {
    await render();

    expect(pill().nativeElement.textContent.trim()).toBe("premiumTrialPillDaysLeft|25");
    expect(fixture.nativeElement.classList).not.toContain("tw-hidden");
  });

  it("says one day is left in its own wording", async () => {
    trial$.next(activeTrial(1));
    await render();

    expect(pill().nativeElement.textContent.trim()).toBe("premiumTrialPillOneDayLeft");
  });

  it("uses the plural wording with two days left", async () => {
    trial$.next(activeTrial(2));
    await render();

    expect(pill().nativeElement.textContent.trim()).toBe("premiumTrialPillDaysLeft|2");
  });

  it("says the trial has ended once it has", async () => {
    trial$.next(endedTrial);
    await render();

    expect(pill().nativeElement.textContent.trim()).toBe("premiumTrialPillEnded");
  });

  it("leads to the subscription page", async () => {
    await render();

    expect(pill().nativeElement.getAttribute("href")).toBe("/settings/subscription");
  });

  it("renders nothing once the ended trial's pill is no longer shown", async () => {
    trial$.next(endedTrial);
    chipVisible$.next(false);
    await render();

    expect(pill()).toBeNull();
    expect(fixture.nativeElement.classList).toContain("tw-hidden");
  });

  it("renders nothing for a user with no trial", async () => {
    trial$.next(null);
    chipVisible$.next(false);
    await render();

    expect(pill()).toBeNull();
    expect(fixture.nativeElement.classList).toContain("tw-hidden");
  });
});
