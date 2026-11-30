import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, Subscription } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import {
  BillingAccountProfileStateService,
  PremiumTrial,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { FakeStateProvider, mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { DialogService } from "@bitwarden/components";
import { StateProvider } from "@bitwarden/state";

import {
  PREMIUM_TRIAL_END_PROMPT_SHOWN,
  PremiumTrialEndPromptService,
} from "./premium-trial-end-prompt.service";
import { PremiumTrialEndedDialogComponent } from "./premium-trial-ended-dialog.component";

describe("PremiumTrialEndPromptService", () => {
  const userId = "00000000-0000-0000-0000-000000000001" as UserId;
  const endDate = new Date("2027-01-31T08:30:00.000Z");
  const activeTrial: PremiumTrial = {
    endDate,
    status: PremiumTrialStatus.Active,
    daysRemaining: 1,
  };
  const endedTrial: PremiumTrial = { endDate, status: PremiumTrialStatus.Ended, daysRemaining: 0 };

  let trial$: BehaviorSubject<PremiumTrial | null>;
  let stateProvider: FakeStateProvider;
  let dialogService: MockProxy<DialogService>;
  let sut: PremiumTrialEndPromptService;
  let subscription: Subscription;

  /** Lets the state write and the dialog call, which follow the trial emission, finish. */
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  const shown = () => stateProvider.getUser(userId, PREMIUM_TRIAL_END_PROMPT_SHOWN);

  beforeEach(() => {
    trial$ = new BehaviorSubject<PremiumTrial | null>(null);
    const accountService = mockAccountServiceWith(userId);
    stateProvider = new FakeStateProvider(accountService);
    dialogService = mock<DialogService>();

    TestBed.configureTestingModule({
      providers: [
        { provide: AccountService, useValue: accountService },
        {
          provide: BillingAccountProfileStateService,
          useValue: mock<BillingAccountProfileStateService>({ premiumTrial$: () => trial$ }),
        },
        { provide: DialogService, useValue: dialogService },
        { provide: StateProvider, useValue: stateProvider },
      ],
    });
    sut = TestBed.inject(PremiumTrialEndPromptService);
  });

  afterEach(() => subscription?.unsubscribe());

  it("shows the prompt when the account's trial has ended", async () => {
    trial$.next(endedTrial);
    subscription = sut.promptWhenTrialEnds$.subscribe();
    await settle();

    expect(dialogService.open).toHaveBeenCalledWith(PremiumTrialEndedDialogComponent);
  });

  it("shows the prompt when the trial ends while the app is open", async () => {
    trial$.next(activeTrial);
    subscription = sut.promptWhenTrialEnds$.subscribe();
    await settle();
    expect(dialogService.open).not.toHaveBeenCalled();

    trial$.next(endedTrial);
    await settle();

    expect(dialogService.open).toHaveBeenCalledTimes(1);
  });

  it("does not show the prompt a second time on the same device", async () => {
    await shown().update(() => true);
    trial$.next(endedTrial);
    subscription = sut.promptWhenTrialEnds$.subscribe();
    await settle();

    expect(dialogService.open).not.toHaveBeenCalled();
  });

  it("records that the prompt was shown, so reopening the app does not repeat it", async () => {
    trial$.next(endedTrial);
    subscription = sut.promptWhenTrialEnds$.subscribe();
    await settle();
    subscription.unsubscribe();

    subscription = sut.promptWhenTrialEnds$.subscribe();
    await settle();

    expect(dialogService.open).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["is still in their trial", activeTrial],
    // Also the case for a user who bought premium or gets it from an organization.
    ["has no trial to report", null],
  ])("does not show the prompt to a user who %s", async (_, trial) => {
    trial$.next(trial);
    subscription = sut.promptWhenTrialEnds$.subscribe();
    await settle();

    expect(dialogService.open).not.toHaveBeenCalled();
  });
});
