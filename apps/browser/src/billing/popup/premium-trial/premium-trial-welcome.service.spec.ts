import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, firstValueFrom, of } from "rxjs";

import {
  BillingAccountProfileStateService,
  PremiumTrial,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { ServerSettings } from "@bitwarden/common/platform/models/domain/server-settings";
import { FakeStateProvider, mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { DialogRef, DialogService } from "@bitwarden/components";
import { StateProvider } from "@bitwarden/state";

import {
  PremiumTrialWelcomeDialogComponent,
  PremiumTrialWelcomeResult,
} from "./premium-trial-welcome-dialog.component";
import {
  PREMIUM_TRIAL_WELCOME_SHOWN,
  PremiumTrialWelcomeService,
} from "./premium-trial-welcome.service";

describe("PremiumTrialWelcomeService", () => {
  const userId = "00000000-0000-0000-0000-000000000001" as UserId;
  const endDate = new Date("2027-01-31T08:30:00.000Z");
  const activeTrial: PremiumTrial = {
    endDate,
    status: PremiumTrialStatus.Active,
    daysRemaining: 30,
    lengthDays: 30,
  };
  const endedTrial: PremiumTrial = {
    endDate,
    status: PremiumTrialStatus.Ended,
    daysRemaining: 0,
    lengthDays: 30,
  };

  let trial$: BehaviorSubject<PremiumTrial | null>;
  let serverSettings$: BehaviorSubject<ServerSettings>;
  let stateProvider: FakeStateProvider;
  let dialogService: MockProxy<DialogService>;
  let sut: PremiumTrialWelcomeService;

  const dialogClosesWith = (result: PremiumTrialWelcomeResult | undefined) =>
    dialogService.open.mockReturnValue({ closed: of(result) } as DialogRef<unknown>);

  const shown = () => stateProvider.getUser(userId, PREMIUM_TRIAL_WELCOME_SHOWN);

  beforeEach(() => {
    trial$ = new BehaviorSubject<PremiumTrial | null>(activeTrial);
    serverSettings$ = new BehaviorSubject(new ServerSettings());
    stateProvider = new FakeStateProvider(mockAccountServiceWith(userId));
    dialogService = mock<DialogService>();
    dialogClosesWith(undefined);

    TestBed.configureTestingModule({
      providers: [
        {
          provide: BillingAccountProfileStateService,
          useValue: mock<BillingAccountProfileStateService>({ premiumTrial$: () => trial$ }),
        },
        { provide: ConfigService, useValue: { serverSettings$ } },
        { provide: DialogService, useValue: dialogService },
        { provide: StateProvider, useValue: stateProvider },
      ],
    });
    sut = TestBed.inject(PremiumTrialWelcomeService);
  });

  it("opens the welcome for a user in a running trial and returns their choice", async () => {
    dialogClosesWith(PremiumTrialWelcomeResult.ImportItems);

    const result = await sut.conditionallyOpen(userId);

    expect(dialogService.open).toHaveBeenCalledWith(PremiumTrialWelcomeDialogComponent, {
      data: { lengthDays: 30 },
    });
    expect(result).toBe(PremiumTrialWelcomeResult.ImportItems);
  });

  it("returns undefined when the user closes the welcome without choosing", async () => {
    expect(await sut.conditionallyOpen(userId)).toBeUndefined();
  });

  it("points to the chip once the welcome is closed without a choice", async () => {
    await sut.conditionallyOpen(userId);

    expect(sut.pointToChip()).toBe(true);
  });

  it.each([PremiumTrialWelcomeResult.ImportItems, PremiumTrialWelcomeResult.AddItem])(
    "does not point to the chip when the user chose %s",
    async (choice) => {
      dialogClosesWith(choice);

      await sut.conditionallyOpen(userId);

      expect(sut.pointToChip()).toBe(false);
    },
  );

  it("does not point to the chip when the welcome is not opened", async () => {
    trial$.next(null);

    await sut.conditionallyOpen(userId);

    expect(sut.pointToChip()).toBe(false);
  });

  it("stops pointing to the chip once the chip has been pointed to", async () => {
    await sut.conditionallyOpen(userId);
    expect(sut.pointToChip()).toBe(true);

    sut.chipPointedTo();

    expect(sut.pointToChip()).toBe(false);
  });

  it("does not open the welcome a second time on the same device", async () => {
    await sut.conditionallyOpen(userId);

    const second = await sut.conditionallyOpen(userId);

    expect(second).toBeNull();
    expect(dialogService.open).toHaveBeenCalledTimes(1);
  });

  it.each([5, 3, 1])(
    "does not open the welcome with %i days left, when the user is being told the trial is ending",
    async (daysRemaining) => {
      trial$.next({ ...activeTrial, daysRemaining });

      expect(await sut.conditionallyOpen(userId)).toBeNull();
      expect(dialogService.open).not.toHaveBeenCalled();
      // Not recorded, so nothing is lost if the account's trial is later reported as longer.
      expect(await firstValueFrom(shown().state$)).toBeFalsy();
    },
  );

  it("still opens the welcome with 6 days left", async () => {
    trial$.next({ ...activeTrial, daysRemaining: 6 });

    await sut.conditionallyOpen(userId);

    expect(dialogService.open).toHaveBeenCalledTimes(1);
  });

  it("records the welcome as shown before it opens", async () => {
    let shownWhenOpened: boolean | null = null;
    dialogService.open.mockImplementation(() => {
      void shown()
        .state$.subscribe((value) => (shownWhenOpened = value))
        .unsubscribe();
      return { closed: of(undefined) } as DialogRef<unknown>;
    });

    await sut.conditionallyOpen(userId);

    // Closing the popup with the welcome on screen must not bring it back the next time.
    expect(shownWhenOpened).toBe(true);
  });

  it.each([
    ["was not given a trial, or has premium", null],
    ["has an ended trial", endedTrial],
    ["has a trial of unknown length", { ...activeTrial, lengthDays: null }],
  ])("does not open the welcome for a user who %s", async (_, trial) => {
    trial$.next(trial);

    expect(await sut.conditionallyOpen(userId)).toBeNull();
    expect(dialogService.open).not.toHaveBeenCalled();
  });

  it("does not open the welcome when the server suppresses onboarding interstitials", async () => {
    serverSettings$.next(new ServerSettings({ suppressOnboardingInterstitials: true }));

    expect(await sut.conditionallyOpen(userId)).toBeNull();
    expect(dialogService.open).not.toHaveBeenCalled();
  });
});
