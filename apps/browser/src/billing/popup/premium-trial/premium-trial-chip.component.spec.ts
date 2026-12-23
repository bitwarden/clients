import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { PremiumTrialEndPromptService } from "@bitwarden/angular/billing/components/premium-trial";
import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import {
  BillingAccountProfileStateService,
  PremiumTrial,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { DialogService } from "@bitwarden/components";

import { PremiumTrialChipBerry } from "./premium-trial-chip-berry";
import { PremiumTrialChipComponent } from "./premium-trial-chip.component";
import { PremiumTrialHubComponent } from "./premium-trial-hub.component";

describe("PremiumTrialChipComponent", () => {
  let fixture: ComponentFixture<PremiumTrialChipComponent>;
  let trial$: BehaviorSubject<PremiumTrial | null>;
  let billingAccountProfileStateService: MockProxy<BillingAccountProfileStateService>;
  let premiumTrialEndPromptService: MockProxy<PremiumTrialEndPromptService>;
  let chipVisible$: BehaviorSubject<boolean>;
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
  const berry = () => fixture.debugElement.query(By.css('[data-testid="premium-trial-berry"]'));

  /** Undefined stands for a client that gives the chip no teal dot. */
  let chipBerry: { visible$: BehaviorSubject<boolean>; clear: jest.Mock } | undefined;

  async function render(account: Account | null = { id: "user-1" } as Account) {
    const accountService = mock<AccountService>();
    accountService.activeAccount$ = of(account);

    await TestBed.configureTestingModule({
      imports: [PremiumTrialChipComponent],
      providers: [
        { provide: AccountService, useValue: accountService },
        { provide: BillingAccountProfileStateService, useValue: billingAccountProfileStateService },
        { provide: DialogService, useValue: dialogService },
        { provide: I18nService, useValue: i18nService },
        { provide: PremiumTrialEndPromptService, useValue: premiumTrialEndPromptService },
        ...(chipBerry
          ? [
              {
                provide: PremiumTrialChipBerry,
                useValue: { visible$: () => chipBerry!.visible$, clear: chipBerry.clear },
              },
            ]
          : []),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(PremiumTrialChipComponent);
    fixture.detectChanges();
  }

  beforeEach(() => {
    chipBerry = undefined;
    trial$ = new BehaviorSubject<PremiumTrial | null>(null);
    billingAccountProfileStateService = mock<BillingAccountProfileStateService>();
    billingAccountProfileStateService.premiumTrial$.mockReturnValue(trial$);
    chipVisible$ = new BehaviorSubject<boolean>(true);
    premiumTrialEndPromptService = mock<PremiumTrialEndPromptService>();
    premiumTrialEndPromptService.chipVisible$.mockReturnValue(chipVisible$);
    dialogService = mock<DialogService>();
    i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key, ...args) => [key, ...args].join(":"));
  });

  afterEach(() => {
    jest.restoreAllMocks();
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
    expect(premiumTrialEndPromptService.openTrialEnded).not.toHaveBeenCalled();
  });

  it("opens the trial-ended prompt once the trial has ended", async () => {
    const open = jest.spyOn(PremiumTrialHubComponent, "open").mockReturnValue(undefined as any);
    trial$.next(endedTrial);
    await render();

    chip().nativeElement.click();
    await fixture.whenStable();

    expect(premiumTrialEndPromptService.openTrialEnded).toHaveBeenCalledWith("user-1");
    expect(open).not.toHaveBeenCalled();
  });

  it("takes no space once the ended trial no longer wants attention", async () => {
    trial$.next(endedTrial);
    await render();

    chipVisible$.next(false);
    fixture.detectChanges();

    expect(fixture.nativeElement.classList).toContain("tw-hidden");
  });

  it("disappears once the ended trial no longer wants attention", async () => {
    trial$.next(endedTrial);
    await render();
    expect(chip()).not.toBeNull();

    // The user chose the Free plan, or a week has passed.
    chipVisible$.next(false);
    fixture.detectChanges();

    expect(chip()).toBeNull();
  });

  describe("teal dot", () => {
    beforeEach(() => {
      trial$.next(activeTrial(30));
      chipBerry = { visible$: new BehaviorSubject<boolean>(true), clear: jest.fn() };
      chipBerry.clear.mockResolvedValue(undefined);
    });

    it("has none in a client that does not supply one", async () => {
      chipBerry = undefined;

      await render();

      expect(chip()).not.toBeNull();
      expect(berry()).toBeNull();
    });

    it("shows while the client says it is due", async () => {
      await render();

      expect(berry()).not.toBeNull();
    });

    it("is the design system's premium berry, without a pulse", async () => {
      await render();

      const element: HTMLElement = berry().nativeElement;
      expect(element.tagName.toLowerCase()).toBe("bit-berry");
      expect(element.querySelector("bit-pulse")).toBeNull();
      expect(element.className).toContain("tw-bg-bg-accent-primary");
    });

    it("sits inside the chip, which places it on the top end corner", async () => {
      await render();

      expect(berry().nativeElement.closest("[bit-chip-action]")).not.toBeNull();
    });

    it("is hidden from screen readers", async () => {
      await render();

      expect(berry().nativeElement.getAttribute("aria-hidden")).toBe("true");
    });

    it("does not show when the client says it is not due", async () => {
      chipBerry!.visible$.next(false);

      await render();

      expect(berry()).toBeNull();
    });

    it("is cleared the first time the chip is selected", async () => {
      await render();

      chip().nativeElement.click();
      await fixture.whenStable();

      expect(chipBerry!.clear).toHaveBeenCalledWith("user-1");
    });

    it("is not cleared again by a chip that carries none", async () => {
      chipBerry!.visible$.next(false);
      await render();

      chip().nativeElement.click();
      await fixture.whenStable();

      expect(chipBerry!.clear).not.toHaveBeenCalled();
    });
  });
});
