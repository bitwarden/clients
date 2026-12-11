import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import {
  BillingAccountProfileStateService,
  PremiumTrial,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import { DialogService } from "@bitwarden/components";

import { BrowserPremiumUpgradePromptService } from "../services/browser-premium-upgrade-prompt.service";

import { PremiumTrialChipComponent } from "./premium-trial-chip.component";
import { PremiumTrialHubComponent } from "./premium-trial-hub.component";

describe("PremiumTrialChipComponent", () => {
  let fixture: ComponentFixture<PremiumTrialChipComponent>;
  let trial$: BehaviorSubject<PremiumTrial | null>;
  let billingAccountProfileStateService: MockProxy<BillingAccountProfileStateService>;
  let premiumUpgradePromptService: MockProxy<PremiumUpgradePromptService>;
  let dialogService: MockProxy<DialogService>;
  let i18nService: MockProxy<I18nService>;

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

  const chip = () => fixture.debugElement.query(By.css('[data-testid="premium-trial-chip"]'));

  async function render(
    account: Account | null = { id: "user-1" } as Account,
    { useOwnUpgradePromptProvider = false } = {},
  ) {
    const accountService = mock<AccountService>();
    accountService.activeAccount$ = of(account);

    // No PremiumUpgradePromptService here: the popup does not provide one app-wide, so the chip
    // must construct with only what the real app gives it.
    TestBed.configureTestingModule({
      imports: [PremiumTrialChipComponent],
      providers: [
        { provide: AccountService, useValue: accountService },
        { provide: BillingAccountProfileStateService, useValue: billingAccountProfileStateService },
        { provide: DialogService, useValue: dialogService },
        { provide: I18nService, useValue: i18nService },
      ],
    });
    if (!useOwnUpgradePromptProvider) {
      // Replaces the chip's own provider, which a module-level provider would not.
      TestBed.overrideProvider(PremiumUpgradePromptService, {
        useValue: premiumUpgradePromptService,
      });
    }
    await TestBed.compileComponents();

    fixture = TestBed.createComponent(PremiumTrialChipComponent);
    fixture.detectChanges();
  }

  beforeEach(() => {
    trial$ = new BehaviorSubject<PremiumTrial | null>(null);
    billingAccountProfileStateService = mock<BillingAccountProfileStateService>();
    billingAccountProfileStateService.premiumTrial$.mockReturnValue(trial$);
    premiumUpgradePromptService = mock<PremiumUpgradePromptService>();
    dialogService = mock<DialogService>();
    i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key, ...args) => [key, ...args].join(":"));
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("constructs with its own browser upgrade prompt service, as the popup provides none", async () => {
    trial$.next(activeTrial(25));

    await render(undefined, { useOwnUpgradePromptProvider: true });

    expect(chip()).not.toBeNull();
    expect(fixture.debugElement.injector.get(PremiumUpgradePromptService)).toBeInstanceOf(
      BrowserPremiumUpgradePromptService,
    );
  });

  it("takes no space when the user has no trial to show", async () => {
    await render();

    // The chip sits in page headers; an empty but present element would shift its neighbours.
    expect(fixture.nativeElement.classList).toContain("tw-hidden");
  });

  it("takes its space back when there is a trial to show", async () => {
    trial$.next(activeTrial(12));
    await render();

    expect(fixture.nativeElement.classList).not.toContain("tw-hidden");
  });

  it("renders nothing when the user has no trial to show", async () => {
    await render();

    expect(chip()).toBeNull();
  });

  it("renders nothing when there is no active account", async () => {
    trial$.next(activeTrial(25));

    await render(null);

    expect(chip()).toBeNull();
    expect(billingAccountProfileStateService.premiumTrial$).not.toHaveBeenCalled();
  });

  it.each([30, 25, 2])("shows the days remaining when %i days are left", async (days) => {
    trial$.next(activeTrial(days));

    await render();

    expect(chip().nativeElement.textContent).toContain(`premiumTrialDaysRemaining:${days}`);
    expect(chip().nativeElement.getAttribute("aria-label")).toBe(
      `premiumTrialChipDaysLabel:${days}`,
    );
  });

  it("uses the singular label on the last day", async () => {
    trial$.next(activeTrial(1));

    await render();

    expect(chip().nativeElement.textContent).toContain("premiumTrialOneDayRemaining");
    expect(chip().nativeElement.getAttribute("aria-label")).toBe("premiumTrialChipOneDayLabel");
  });

  it("says the trial ended once it has", async () => {
    trial$.next(endedTrial);

    await render();

    expect(chip().nativeElement.textContent).toContain("premiumTrialEnded");
    expect(chip().nativeElement.getAttribute("aria-label")).toBe("premiumTrialChipEndedLabel");
  });

  it("disappears as soon as the trial no longer applies, such as after a purchase", async () => {
    trial$.next(activeTrial(12));
    await render();
    expect(chip()).not.toBeNull();

    trial$.next(null);
    fixture.detectChanges();

    expect(chip()).toBeNull();
  });

  it("opens the trial hub during an active trial", async () => {
    const open = jest.spyOn(PremiumTrialHubComponent, "open").mockReturnValue(undefined as any);
    trial$.next(activeTrial(12));
    await render();

    chip().nativeElement.click();

    expect(open).toHaveBeenCalledWith(dialogService);
    expect(premiumUpgradePromptService.promptForPremium).not.toHaveBeenCalled();
  });

  it("opens the upgrade prompt once the trial has ended", async () => {
    const open = jest.spyOn(PremiumTrialHubComponent, "open").mockReturnValue(undefined as any);
    trial$.next(endedTrial);
    await render();

    chip().nativeElement.click();
    await fixture.whenStable();

    expect(premiumUpgradePromptService.promptForPremium).toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });
});
