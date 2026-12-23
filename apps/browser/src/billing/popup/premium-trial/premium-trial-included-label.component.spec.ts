import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import {
  BillingAccountProfileStateService,
  PremiumTrial,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { PremiumTrialIncludedLabelComponent } from "./premium-trial-included-label.component";

describe("PremiumTrialIncludedLabelComponent", () => {
  let fixture: ComponentFixture<PremiumTrialIncludedLabelComponent>;
  let trial$: BehaviorSubject<PremiumTrial | null>;

  const trial = (status: PremiumTrialStatus): PremiumTrial => ({
    endDate: new Date("2027-01-31T08:30:00.000Z"),
    status,
    daysRemaining: status === PremiumTrialStatus.Active ? 25 : 0,
    lengthDays: 30,
  });

  const host = (): HTMLElement => fixture.nativeElement;

  beforeEach(() => {
    trial$ = new BehaviorSubject<PremiumTrial | null>(trial(PremiumTrialStatus.Active));
    const billingAccountProfileStateService = mock<BillingAccountProfileStateService>();
    billingAccountProfileStateService.premiumTrial$.mockReturnValue(trial$);

    TestBed.configureTestingModule({
      imports: [PremiumTrialIncludedLabelComponent],
      providers: [
        { provide: AccountService, useValue: { activeAccount$: of({ id: "user-1" } as Account) } },
        { provide: BillingAccountProfileStateService, useValue: billingAccountProfileStateService },
        { provide: I18nService, useValue: { t: (key: string) => key } },
      ],
    });
  });

  function render() {
    fixture = TestBed.createComponent(PremiumTrialIncludedLabelComponent);
    fixture.detectChanges();
  }

  it("says the feature is included during an active trial", () => {
    render();

    expect(host().textContent?.trim()).toBe("premiumTrialIncluded");
    expect(host().classList).not.toContain("tw-hidden");
  });

  it("goes away when the trial ends", () => {
    render();

    trial$.next(trial(PremiumTrialStatus.Ended));
    fixture.detectChanges();

    expect(host().textContent?.trim()).toBe("");
    expect(host().classList).toContain("tw-hidden");
  });

  it.each([
    ["the trial has ended", trial(PremiumTrialStatus.Ended)],
    ["the user has no trial to report", null],
  ])("renders nothing and takes no space when %s", (_, current) => {
    trial$.next(current);

    render();

    expect(host().textContent?.trim()).toBe("");
    expect(host().classList).toContain("tw-hidden");
  });
});
