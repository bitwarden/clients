import { TestBed } from "@angular/core/testing";
import { BehaviorSubject, firstValueFrom } from "rxjs";

import {
  BillingAccountProfileStateService,
  PremiumTrial,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { FakeStateProvider, mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { StateProvider } from "@bitwarden/state";

import {
  PremiumTrialTourStop,
  PremiumTrialProgress,
  PremiumTrialProgressService,
} from "./premium-trial-progress.service";
import {
  PREMIUM_TRIAL_TOUR,
  PremiumTrialExploreCoachMark,
  PremiumTrialTourService,
} from "./premium-trial-tour.service";

describe("PremiumTrialTourService", () => {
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
  const { Health, ShareViaLink, SendFiles } = PremiumTrialTourStop;

  let trial$: BehaviorSubject<PremiumTrial | null>;
  let available$: BehaviorSubject<PremiumTrialTourStop[]>;
  let progress$: BehaviorSubject<PremiumTrialProgress>;
  let stateProvider: FakeStateProvider;
  let sut: PremiumTrialTourService;

  const tourState = () => stateProvider.getUser(userId, PREMIUM_TRIAL_TOUR);
  const dueStop = () => firstValueFrom(sut.dueStop$(userId));
  const tried = (...features: PremiumTrialTourStop[]) =>
    progress$.next({
      health: features.includes(Health),
      shareViaLink: features.includes(ShareViaLink),
      sendFiles: features.includes(SendFiles),
      fileAttachments: false,
      archive: false,
      verificationCodes: false,
    });

  beforeEach(() => {
    trial$ = new BehaviorSubject<PremiumTrial | null>(activeTrial);
    available$ = new BehaviorSubject<PremiumTrialTourStop[]>([Health, ShareViaLink, SendFiles]);
    progress$ = new BehaviorSubject<PremiumTrialProgress>({
      health: false,
      shareViaLink: false,
      sendFiles: false,
      fileAttachments: false,
      archive: false,
      verificationCodes: false,
    });
    stateProvider = new FakeStateProvider(mockAccountServiceWith(userId));

    TestBed.configureTestingModule({
      providers: [
        {
          provide: BillingAccountProfileStateService,
          useValue: { premiumTrial$: () => trial$ },
        },
        {
          provide: PremiumTrialProgressService,
          useValue: { availableFeatures$: () => available$, progress$: () => progress$ },
        },
        { provide: StateProvider, useValue: stateProvider },
      ],
    });
    sut = TestBed.inject(PremiumTrialTourService);
  });

  it("remembers the tour through a lock and a logout", () => {
    expect(PREMIUM_TRIAL_TOUR.clearOn).toEqual([]);
  });

  describe("start", () => {
    it("begins the tour for a user in a running trial", async () => {
      await sut.start(userId);

      expect(await firstValueFrom(tourState().state$)).toEqual({ started: true, shown: [] });
    });

    it.each([
      ["has no trial", null],
      ["has a trial that ended", endedTrial],
    ])("does nothing for a user who %s", async (_, trial) => {
      trial$.next(trial);

      await sut.start(userId);

      expect(await firstValueFrom(tourState().state$)).toBeNull();
    });

    it("keeps the stops already shown when a later import succeeds", async () => {
      await sut.start(userId);
      await sut.markShown(userId, Health);

      await sut.start(userId);

      expect(await firstValueFrom(tourState().state$)).toEqual({ started: true, shown: [Health] });
    });
  });

  describe("dueStop$", () => {
    it("has nothing due before an import has succeeded", async () => {
      expect(await dueStop()).toBeNull();
    });

    it.each([
      ["has no trial", null],
      ["has a trial that ended", endedTrial],
    ])("does not watch the user's progress when the user %s", async (_, trial) => {
      await sut.start(userId);
      trial$.next(trial);

      const subscription = sut.dueStop$(userId).subscribe();

      expect(progress$.observed).toBe(false);
      subscription.unsubscribe();
    });

    it("makes Health due once the tour has begun", async () => {
      await sut.start(userId);

      expect(await dueStop()).toBe(Health);
    });

    it("does not bring a coach mark back once it has been shown", async () => {
      await sut.start(userId);
      await sut.markShown(userId, Health);

      expect(await dueStop()).toBeNull();
    });

    it("holds the next stop back until the feature before it has been tried", async () => {
      await sut.start(userId);
      await sut.markShown(userId, Health);

      // Health's coach mark was closed without a scan being run.
      expect(await dueStop()).toBeNull();

      tried(Health);
      expect(await dueStop()).toBe(ShareViaLink);
    });

    it("makes send files due after Health and share via link are tried", async () => {
      await sut.start(userId);
      tried(Health, ShareViaLink);

      expect(await dueStop()).toBe(SendFiles);
    });

    it("skips the coach mark of a feature tried before its turn came", async () => {
      // The user found Health on their own before importing anything.
      tried(Health);
      await sut.start(userId);

      expect(await dueStop()).toBe(ShareViaLink);
    });

    it("has nothing due once every feature is tried", async () => {
      await sut.start(userId);
      tried(Health, ShareViaLink, SendFiles);

      expect(await dueStop()).toBeNull();
    });

    it("leaves out a stop for a feature the user cannot open", async () => {
      available$.next([ShareViaLink, SendFiles]);
      await sut.start(userId);

      expect(await dueStop()).toBe(ShareViaLink);
    });

    it("has nothing due after the trial ends", async () => {
      await sut.start(userId);
      trial$.next(endedTrial);

      expect(await dueStop()).toBeNull();
    });
  });

  describe("request", () => {
    it("has no coach mark asked for to begin with", async () => {
      expect(await firstValueFrom(sut.requested$)).toBeNull();
    });

    it("holds the coach mark the hub asks for until it is answered", async () => {
      sut.request(PremiumTrialExploreCoachMark.Archive);
      expect(await firstValueFrom(sut.requested$)).toBe(PremiumTrialExploreCoachMark.Archive);

      sut.clearRequest();
      expect(await firstValueFrom(sut.requested$)).toBeNull();
    });

    it("does not make a stop of the tour due, or record anything", async () => {
      await sut.start(userId);
      tried(Health, ShareViaLink);

      sut.request(PremiumTrialExploreCoachMark.FileAttachments);

      expect(await dueStop()).toBe(SendFiles);
      expect((await firstValueFrom(tourState().state$))?.shown).toEqual([]);
    });
  });

  describe("markShown", () => {
    it("records a stop once", async () => {
      await sut.start(userId);

      await sut.markShown(userId, Health);
      await sut.markShown(userId, Health);

      expect(await firstValueFrom(tourState().state$)).toEqual({ started: true, shown: [Health] });
    });
  });
});
