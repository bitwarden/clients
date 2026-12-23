import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, firstValueFrom, of, Subject, Subscription } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import {
  BillingAccountProfileStateService,
  PremiumTrial,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { FakeStateProvider, mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { DialogRef, DialogService } from "@bitwarden/components";
import { StateProvider } from "@bitwarden/state";

import {
  PREMIUM_TRIAL_END_ACKNOWLEDGED,
  PREMIUM_TRIAL_END_FIRST_SHOWN,
  PREMIUM_TRIAL_REMINDER_SHOWN,
  PremiumTrialEndPromptService,
} from "./premium-trial-end-prompt.service";
import {
  PremiumTrialEndedDialogComponent,
  PremiumTrialEndedResult,
} from "./premium-trial-ended-dialog.component";
import { PremiumTrialFreePlanDialogComponent } from "./premium-trial-free-plan-dialog.component";
import { PremiumTrialReminderDialogComponent } from "./premium-trial-reminder-dialog.component";

describe("PremiumTrialEndPromptService", () => {
  const userId = "00000000-0000-0000-0000-000000000001" as UserId;
  const DAY = 24 * 60 * 60 * 1000;

  const activeTrial = (daysRemaining: number): PremiumTrial => ({
    endDate: new Date(Date.now() + daysRemaining * DAY),
    status: PremiumTrialStatus.Active,
    daysRemaining,
    lengthDays: 30,
  });
  const endedTrial = (daysAgo: number): PremiumTrial => ({
    endDate: new Date(Date.now() - daysAgo * DAY),
    status: PremiumTrialStatus.Ended,
    daysRemaining: 0,
    lengthDays: 30,
  });

  let trial$: BehaviorSubject<PremiumTrial | null>;
  let stateProvider: FakeStateProvider;
  let dialogService: MockProxy<DialogService>;
  let sut: PremiumTrialEndPromptService;
  let subscription: Subscription | undefined;

  /** Lets the state writes and dialog calls that follow a trial emission finish. */
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  const acknowledged = () => stateProvider.getUser(userId, PREMIUM_TRIAL_END_ACKNOWLEDGED);
  const reminderShown = () => stateProvider.getUser(userId, PREMIUM_TRIAL_REMINDER_SHOWN);
  const endFirstShown = () => stateProvider.getUser(userId, PREMIUM_TRIAL_END_FIRST_SHOWN);

  /** Makes every dialog close at once with the given result. */
  const dialogsCloseWith = (result: unknown) =>
    dialogService.open.mockReturnValue({ closed: of(result) } as DialogRef<unknown>);

  const opened = (component: unknown) =>
    dialogService.open.mock.calls.filter(([c]) => c === component).length;

  const watch = async () => {
    subscription = sut.promptWhenTrialEnds$.subscribe();
    await settle();
  };

  beforeEach(() => {
    trial$ = new BehaviorSubject<PremiumTrial | null>(null);
    const accountService = mockAccountServiceWith(userId);
    stateProvider = new FakeStateProvider(accountService);
    dialogService = mock<DialogService>();
    dialogsCloseWith(undefined);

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

  // On web, plain disk state is sessionStorage and is lost when the tab closes.
  it.each([
    ["the Free plan choice", PREMIUM_TRIAL_END_ACKNOWLEDGED],
    ["when the prompt was first shown", PREMIUM_TRIAL_END_FIRST_SHOWN],
    ["the reminder flag", PREMIUM_TRIAL_REMINDER_SHOWN],
  ])("keeps %s in web storage that outlives the tab", (_name, key) => {
    expect(key.stateDefinition.storageLocationOverrides.web).toBe("disk-local");
  });

  describe("reminder", () => {
    it.each([5, 4, 3])("reminds the user with %i days left", async (daysRemaining) => {
      trial$.next(activeTrial(daysRemaining));
      await watch();

      expect(dialogService.open).toHaveBeenCalledWith(PremiumTrialReminderDialogComponent, {
        data: { daysRemaining },
      });
    });

    it.each([
      ["more than 5 days are left", 6],
      // In the last two days the trial hub carries the message instead.
      ["2 days are left", 2],
      ["1 day is left", 1],
    ])("does not remind the user when %s", async (_, daysRemaining) => {
      trial$.next(activeTrial(daysRemaining));
      await watch();

      expect(dialogService.open).not.toHaveBeenCalled();
    });

    it("reminds the user only once on a device", async () => {
      trial$.next(activeTrial(5));
      await watch();
      trial$.next(activeTrial(4));
      await settle();
      subscription?.unsubscribe();
      await watch();

      expect(opened(PremiumTrialReminderDialogComponent)).toBe(1);
      expect(await firstValueFrom(reminderShown().state$)).toBe(true);
    });
  });

  describe("trial ended", () => {
    it.each([0, 3, 6])("shows the prompt %i days after the trial ended", async (daysAgo) => {
      trial$.next(endedTrial(daysAgo));
      await watch();

      expect(opened(PremiumTrialEndedDialogComponent)).toBe(1);
    });

    it("shows the prompt on the first open just under 30 days after the trial ended", async () => {
      trial$.next(endedTrial(29));
      await watch();

      expect(opened(PremiumTrialEndedDialogComponent)).toBe(1);
    });

    it("does not show the prompt for the first time more than 30 days after the trial ended", async () => {
      // A new device, a fresh install or cleared site data: nothing is remembered here.
      trial$.next(endedTrial(30.1));
      await watch();

      expect(dialogService.open).not.toHaveBeenCalled();
    });

    it("records when this client first showed the prompt, and only once", async () => {
      trial$.next(endedTrial(1));
      await watch();
      const firstShown = await firstValueFrom(endFirstShown().state$);
      expect(firstShown).toBeGreaterThan(Date.now() - DAY);

      await sut.openTrialEnded(userId);

      expect(await firstValueFrom(endFirstShown().state$)).toBe(firstShown);
    });

    it("does not show the prompt more than 7 days after this client first showed it", async () => {
      await endFirstShown().update(() => Date.now() - 7.1 * DAY);
      trial$.next(endedTrial(9));
      await watch();

      expect(dialogService.open).not.toHaveBeenCalled();
    });

    it("keeps the full 7 days when this client first showed the prompt late", async () => {
      // First shown on day 29 after the trial ended; it is now day 33, 4 days into the 7.
      await endFirstShown().update(() => Date.now() - 4 * DAY);
      trial$.next(endedTrial(33));
      await watch();

      expect(opened(PremiumTrialEndedDialogComponent)).toBe(1);
      expect(await firstValueFrom(sut.chipVisible$(userId))).toBe(true);
    });

    it("still shows the prompt just under 7 days after this client first showed it", async () => {
      await endFirstShown().update(() => Date.now() - 6.9 * DAY);
      trial$.next(endedTrial(20));
      await watch();

      expect(opened(PremiumTrialEndedDialogComponent)).toBe(1);
    });

    it("shows the prompt when the trial ends while the app is open", async () => {
      trial$.next(activeTrial(1));
      await watch();
      expect(dialogService.open).not.toHaveBeenCalled();

      trial$.next(endedTrial(0));
      await settle();

      expect(opened(PremiumTrialEndedDialogComponent)).toBe(1);
    });

    it("shows the prompt once for each start of the app while the user has not chosen", async () => {
      trial$.next(endedTrial(1));
      await watch();
      // The same screen is opened again without restarting the app.
      subscription?.unsubscribe();
      await watch();

      expect(opened(PremiumTrialEndedDialogComponent)).toBe(1);
      // Closing the prompt without choosing leaves the question open for the next start.
      expect(await firstValueFrom(acknowledged().state$)).toBeFalsy();
    });

    // The browser extension builds a new popup, and a new copy of this service, on every open.
    it("does not show the prompt again when the extension popup is reopened", async () => {
      trial$.next(endedTrial(1));
      await watch();
      subscription?.unsubscribe();

      const reopenedPopup = TestBed.runInInjectionContext(() => new PremiumTrialEndPromptService());
      subscription = reopenedPopup.promptWhenTrialEnds$.subscribe();
      await settle();

      expect(opened(PremiumTrialEndedDialogComponent)).toBe(1);
    });

    it("does not show the prompt again after the chip has opened it", async () => {
      trial$.next(endedTrial(1));
      await sut.openTrialEnded(userId);

      await watch();

      expect(opened(PremiumTrialEndedDialogComponent)).toBe(1);
    });

    it("records the choice of the Free plan and confirms it", async () => {
      dialogsCloseWith(PremiumTrialEndedResult.DowngradeToFree);
      trial$.next(endedTrial(1));
      await watch();

      expect(await firstValueFrom(acknowledged().state$)).toBe(true);
      expect(opened(PremiumTrialFreePlanDialogComponent)).toBe(1);
    });

    it("does not confirm the Free plan when the user chooses to keep premium", async () => {
      dialogsCloseWith(PremiumTrialEndedResult.KeepPremium);
      trial$.next(endedTrial(1));
      await watch();

      expect(await firstValueFrom(acknowledged().state$)).toBeFalsy();
      expect(opened(PremiumTrialFreePlanDialogComponent)).toBe(0);
    });

    it("does not show the prompt again once the user has chosen the Free plan", async () => {
      await acknowledged().update(() => true);
      trial$.next(endedTrial(1));
      await watch();

      expect(dialogService.open).not.toHaveBeenCalled();
    });

    // Also the case for a user who bought premium or gets it from an organization.
    it("does not show anything to a user with no trial to report", async () => {
      trial$.next(null);
      await watch();

      expect(dialogService.open).not.toHaveBeenCalled();
    });
  });

  describe("a client left open past the trial-ended window", () => {
    const HOUR = 60 * 60 * 1000;

    afterEach(() => jest.useRealTimers());

    it("hides the chip when the 7 days since the prompt was first shown run out", async () => {
      await endFirstShown().update(() => Date.now() - 7 * DAY + HOUR / 2);
      trial$.next(endedTrial(8));
      jest.useFakeTimers();
      const visible: boolean[] = [];
      subscription = sut.chipVisible$(userId).subscribe((v) => visible.push(v));
      await jest.advanceTimersByTimeAsync(0);
      expect(visible).toEqual([true]);

      await jest.advanceTimersByTimeAsync(HOUR);

      expect(visible).toEqual([true, false]);
    });

    it("hides the chip when the 30 days since the trial ended run out", async () => {
      trial$.next({ ...endedTrial(30), endDate: new Date(Date.now() - 30 * DAY + HOUR / 2) });
      jest.useFakeTimers();
      const visible: boolean[] = [];
      subscription = sut.chipVisible$(userId).subscribe((v) => visible.push(v));
      await jest.advanceTimersByTimeAsync(0);
      expect(visible).toEqual([true]);

      await jest.advanceTimersByTimeAsync(HOUR);

      expect(visible).toEqual([true, false]);
    });

    it("keeps the chip through a long wait while the window is still open", async () => {
      await endFirstShown().update(() => Date.now() - 2 * DAY);
      trial$.next(endedTrial(3));
      jest.useFakeTimers();
      const visible: boolean[] = [];
      subscription = sut.chipVisible$(userId).subscribe((v) => visible.push(v));

      await jest.advanceTimersByTimeAsync(3 * HOUR);

      expect(visible).toEqual([true]);
    });

    it("waits no more than an hour between checks of a long window", async () => {
      trial$.next({ ...endedTrial(0), endDate: new Date(Date.now() - HOUR) });
      jest.useFakeTimers();
      const setIntervalSpy = jest.spyOn(global, "setInterval");
      subscription = sut.chipVisible$(userId).subscribe();
      await jest.advanceTimersByTimeAsync(0);

      expect(Math.max(...setIntervalSpy.mock.calls.map(([, ms]) => ms ?? 0))).toBe(HOUR);
    });

    it("keeps the chip through a whole 30-day window, then hides it and stops checking", async () => {
      trial$.next({ ...endedTrial(0), endDate: new Date(Date.now()) });
      jest.useFakeTimers();
      const visible: boolean[] = [];
      const errors: unknown[] = [];
      subscription = sut.chipVisible$(userId).subscribe({
        next: (v) => visible.push(v),
        error: (e: unknown) => errors.push(e),
      });

      await jest.advanceTimersByTimeAsync(30 * DAY - HOUR);
      expect(visible).toEqual([true]);

      await jest.advanceTimersByTimeAsync(2 * HOUR);

      expect(visible).toEqual([true, false]);
      expect(errors).toEqual([]);
      expect(jest.getTimerCount()).toBe(0);
    });
  });

  describe("promptIfDue", () => {
    it("shows the trial-ended prompt when it is due and says so", async () => {
      trial$.next(endedTrial(1));

      expect(await sut.promptIfDue(userId)).toBe(true);
      expect(opened(PremiumTrialEndedDialogComponent)).toBe(1);
    });

    it("shows the reminder when it is due and says so", async () => {
      trial$.next(activeTrial(5));

      expect(await sut.promptIfDue(userId)).toBe(true);
      expect(opened(PremiumTrialReminderDialogComponent)).toBe(1);
    });

    it("shows nothing and says so when no prompt is due", async () => {
      trial$.next(activeTrial(20));

      expect(await sut.promptIfDue(userId)).toBe(false);
      expect(dialogService.open).not.toHaveBeenCalled();
    });

    it("does not show the trial-ended prompt a second time", async () => {
      trial$.next(endedTrial(1));
      await sut.promptIfDue(userId);

      expect(await sut.promptIfDue(userId)).toBe(false);
      expect(opened(PremiumTrialEndedDialogComponent)).toBe(1);
    });

    it("waits for the Free plan confirmation to close before it resolves", async () => {
      const freePlanClosed = new Subject<void>();
      dialogService.open.mockImplementation(
        (component) =>
          ({
            closed:
              component === PremiumTrialFreePlanDialogComponent
                ? freePlanClosed
                : of(PremiumTrialEndedResult.DowngradeToFree),
          }) as DialogRef<unknown>,
      );
      trial$.next(endedTrial(1));
      let resolved = false;
      const prompted = sut.promptIfDue(userId).then(() => (resolved = true));
      await settle();
      await settle();

      expect(opened(PremiumTrialFreePlanDialogComponent)).toBe(1);
      expect(resolved).toBe(false);

      freePlanClosed.next();
      freePlanClosed.complete();
      await prompted;

      expect(resolved).toBe(true);
    });
  });

  describe("chipVisible$", () => {
    const visible = () => firstValueFrom(sut.chipVisible$(userId));

    it("is shown during the trial", async () => {
      trial$.next(activeTrial(25));

      expect(await visible()).toBe(true);
    });

    it("is shown after the trial ends until this client has shown the prompt for 7 days", async () => {
      trial$.next(endedTrial(29));
      expect(await visible()).toBe(true);

      await endFirstShown().update(() => Date.now() - 6.9 * DAY);
      expect(await visible()).toBe(true);
    });

    it("is hidden once the user has chosen the Free plan", async () => {
      await acknowledged().update(() => true);
      trial$.next(endedTrial(1));

      expect(await visible()).toBe(false);
    });

    it("is hidden more than 7 days after this client first showed the prompt", async () => {
      await endFirstShown().update(() => Date.now() - 7.1 * DAY);
      trial$.next(endedTrial(9));

      expect(await visible()).toBe(false);
    });

    it("is hidden on a client that never showed the prompt, 30 days after the trial ended", async () => {
      trial$.next(endedTrial(30.1));

      expect(await visible()).toBe(false);
    });

    it("is hidden for a user with no trial to report", async () => {
      trial$.next(null);

      expect(await visible()).toBe(false);
    });
  });
});
