import { firstValueFrom } from "rxjs";

import {
  FakeAccountService,
  mockAccountServiceWith,
  FakeStateProvider,
  FakeSingleUserState,
} from "../../../../spec";
import { UserId } from "../../../types/guid";
import { BillingAccountProfile, PremiumTrial, PremiumTrialStatus } from "../../abstractions";

import {
  BILLING_ACCOUNT_PROFILE_KEY_DEFINITION,
  DefaultBillingAccountProfileStateService,
} from "./billing-account-profile-state.service";

describe("BillingAccountProfileStateService", () => {
  let stateProvider: FakeStateProvider;
  let sut: DefaultBillingAccountProfileStateService;
  let userBillingAccountProfileState: FakeSingleUserState<BillingAccountProfile>;
  let accountService: FakeAccountService;

  const userId = "fakeUserId" as UserId;

  beforeEach(() => {
    accountService = mockAccountServiceWith(userId);
    stateProvider = new FakeStateProvider(accountService);

    sut = new DefaultBillingAccountProfileStateService(stateProvider);

    userBillingAccountProfileState = stateProvider.singleUser.getFake(
      userId,
      BILLING_ACCOUNT_PROFILE_KEY_DEFINITION,
    );
  });

  afterEach(() => {
    return jest.resetAllMocks();
  });

  describe("hasPremiumFromAnyOrganization$", () => {
    it("returns true when they have premium from an organization", async () => {
      userBillingAccountProfileState.nextState({
        hasPremiumPersonally: false,
        hasPremiumFromAnyOrganization: true,
      });

      expect(await firstValueFrom(sut.hasPremiumFromAnyOrganization$(userId))).toBe(true);
    });

    it("return false when they do not have premium from an organization", async () => {
      userBillingAccountProfileState.nextState({
        hasPremiumPersonally: false,
        hasPremiumFromAnyOrganization: false,
      });

      expect(await firstValueFrom(sut.hasPremiumFromAnyOrganization$(userId))).toBe(false);
    });
  });

  describe("hasPremiumPersonally$", () => {
    it("returns true when the user has premium personally", async () => {
      userBillingAccountProfileState.nextState({
        hasPremiumPersonally: true,
        hasPremiumFromAnyOrganization: false,
      });

      expect(await firstValueFrom(sut.hasPremiumPersonally$(userId))).toBe(true);
    });

    it("returns false when the user does not have premium personally", async () => {
      userBillingAccountProfileState.nextState({
        hasPremiumPersonally: false,
        hasPremiumFromAnyOrganization: false,
      });

      expect(await firstValueFrom(sut.hasPremiumPersonally$(userId))).toBe(false);
    });
  });

  describe("hasPremiumFromAnySource$", () => {
    it("returns true when the user has premium personally", async () => {
      userBillingAccountProfileState.nextState({
        hasPremiumPersonally: true,
        hasPremiumFromAnyOrganization: false,
      });

      expect(await firstValueFrom(sut.hasPremiumFromAnySource$(userId))).toBe(true);
    });

    it("returns true when the user has premium from an organization", async () => {
      userBillingAccountProfileState.nextState({
        hasPremiumPersonally: false,
        hasPremiumFromAnyOrganization: true,
      });

      expect(await firstValueFrom(sut.hasPremiumFromAnySource$(userId))).toBe(true);
    });

    it("returns true when they have premium personally AND from an organization", async () => {
      userBillingAccountProfileState.nextState({
        hasPremiumPersonally: true,
        hasPremiumFromAnyOrganization: true,
      });

      expect(await firstValueFrom(sut.hasPremiumFromAnySource$(userId))).toBe(true);
    });
  });

  describe("setHasPremium", () => {
    it("should update the user's state when called", async () => {
      await sut.setHasPremium(true, false, userId);

      expect(await firstValueFrom(sut.hasPremiumFromAnyOrganization$(userId))).toBe(false);
      expect(await firstValueFrom(sut.hasPremiumPersonally$(userId))).toBe(true);
      expect(await firstValueFrom(sut.hasPremiumFromAnySource$(userId))).toBe(true);
    });
  });
  describe("reverse Premium trial", () => {
    const MS_PER_DAY = 24 * 60 * 60 * 1000;
    const now = new Date("2027-01-01T12:00:00.000Z");
    const daysFromNow = (days: number) => new Date(now.getTime() + days * MS_PER_DAY).toISOString();

    beforeEach(() => {
      jest.useFakeTimers();
      jest.setSystemTime(now);
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    const trialProfile = (
      overrides: Partial<BillingAccountProfile> = {},
    ): BillingAccountProfile => ({
      hasPremiumPersonally: false,
      hasPremiumFromAnyOrganization: false,
      premiumTrialEndDate: daysFromNow(30),
      ...overrides,
    });

    describe("hasPremiumFromAnySource$", () => {
      it("returns true during an active trial", async () => {
        userBillingAccountProfileState.nextState(trialProfile());

        expect(await firstValueFrom(sut.hasPremiumFromAnySource$(userId))).toBe(true);
      });

      it("returns false once the trial end date has passed", async () => {
        userBillingAccountProfileState.nextState(
          trialProfile({ premiumTrialEndDate: daysFromNow(-1) }),
        );

        expect(await firstValueFrom(sut.hasPremiumFromAnySource$(userId))).toBe(false);
      });

      it("returns false at exactly the trial end date", async () => {
        userBillingAccountProfileState.nextState(
          trialProfile({ premiumTrialEndDate: now.toISOString() }),
        );

        expect(await firstValueFrom(sut.hasPremiumFromAnySource$(userId))).toBe(false);
      });

      it("returns false when there is no trial end date", async () => {
        userBillingAccountProfileState.nextState(trialProfile({ premiumTrialEndDate: null }));

        expect(await firstValueFrom(sut.hasPremiumFromAnySource$(userId))).toBe(false);
      });

      it("returns false when there is no state", async () => {
        userBillingAccountProfileState.nextState(null);

        expect(await firstValueFrom(sut.hasPremiumFromAnySource$(userId))).toBe(false);
      });

      it("returns false when the stored trial end date is not a date", async () => {
        userBillingAccountProfileState.nextState(trialProfile({ premiumTrialEndDate: "nonsense" }));

        expect(await firstValueFrom(sut.hasPremiumFromAnySource$(userId))).toBe(false);
      });

      it("switches to false when the trial ends, without a sync", () => {
        userBillingAccountProfileState.nextState(
          trialProfile({ premiumTrialEndDate: daysFromNow(29.5) }),
        );
        const emissions: boolean[] = [];
        const subscription = sut
          .hasPremiumFromAnySource$(userId)
          .subscribe((v) => emissions.push(v));

        jest.advanceTimersByTime(29.5 * MS_PER_DAY - 1);
        expect(emissions).toEqual([true]);

        jest.advanceTimersByTime(1);
        expect(emissions).toEqual([true, false]);

        subscription.unsubscribe();
      });

      it("stays true after a trial ends for a user who bought premium", () => {
        userBillingAccountProfileState.nextState(
          trialProfile({ premiumTrialEndDate: daysFromNow(1), hasPremiumPersonally: true }),
        );
        const emissions: boolean[] = [];
        const subscription = sut
          .hasPremiumFromAnySource$(userId)
          .subscribe((v) => emissions.push(v));

        jest.advanceTimersByTime(3 * MS_PER_DAY);
        expect(emissions).toEqual([true]);

        subscription.unsubscribe();
      });
    });

    describe("hasPremiumFromPaidOrOrganization$", () => {
      it("returns false during an active trial, so a trial user can start a purchase", async () => {
        userBillingAccountProfileState.nextState(trialProfile());

        expect(await firstValueFrom(sut.hasPremiumFromPaidOrOrganization$(userId))).toBe(false);
      });

      it.each([
        { hasPremiumPersonally: true, hasPremiumFromAnyOrganization: false },
        { hasPremiumPersonally: false, hasPremiumFromAnyOrganization: true },
      ])("returns true for %o", async (premium) => {
        userBillingAccountProfileState.nextState(trialProfile(premium));

        expect(await firstValueFrom(sut.hasPremiumFromPaidOrOrganization$(userId))).toBe(true);
      });

      it("returns false when there is no state", async () => {
        userBillingAccountProfileState.nextState(null);

        expect(await firstValueFrom(sut.hasPremiumFromPaidOrOrganization$(userId))).toBe(false);
      });
    });

    describe("premiumTrial$", () => {
      it("returns the active trial with days remaining rounded up", async () => {
        const endDate = new Date(now.getTime() + 9 * MS_PER_DAY + 60_000).toISOString();
        userBillingAccountProfileState.nextState(trialProfile({ premiumTrialEndDate: endDate }));

        expect(await firstValueFrom(sut.premiumTrial$(userId))).toEqual({
          endDate: new Date(endDate),
          status: PremiumTrialStatus.Active,
          daysRemaining: 10,
          lengthDays: null,
        });
      });

      it("reports the length of the trial from its start date to its end date", async () => {
        userBillingAccountProfileState.nextState(
          trialProfile({
            premiumTrialStartDate: daysFromNow(-4),
            premiumTrialEndDate: daysFromNow(10),
          }),
        );

        expect((await firstValueFrom(sut.premiumTrial$(userId)))?.lengthDays).toBe(14);
      });

      it.each([
        ["is missing", undefined],
        ["is not a date", "nonsense"],
        ["is not before the end date", daysFromNow(10)],
      ])("reports no length when the start date %s", async (_, premiumTrialStartDate) => {
        userBillingAccountProfileState.nextState(
          trialProfile({ premiumTrialStartDate, premiumTrialEndDate: daysFromNow(10) }),
        );

        expect((await firstValueFrom(sut.premiumTrial$(userId)))?.lengthDays).toBeNull();
      });

      it("returns an ended trial with zero days remaining", async () => {
        const endDate = daysFromNow(-3);
        userBillingAccountProfileState.nextState(trialProfile({ premiumTrialEndDate: endDate }));

        expect(await firstValueFrom(sut.premiumTrial$(userId))).toEqual({
          endDate: new Date(endDate),
          status: PremiumTrialStatus.Ended,
          daysRemaining: 0,
          lengthDays: null,
        });
      });

      it.each([
        ["there is no trial end date", { premiumTrialEndDate: null }],
        ["the trial end date is absent", { premiumTrialEndDate: undefined }],
        ["the user has premium personally", { hasPremiumPersonally: true }],
        ["the user has premium from an organization", { hasPremiumFromAnyOrganization: true }],
      ])("returns null when %s", async (_, overrides) => {
        userBillingAccountProfileState.nextState(trialProfile(overrides));

        expect(await firstValueFrom(sut.premiumTrial$(userId))).toBeNull();
      });

      it("counts down each day and then reports the trial ended", () => {
        userBillingAccountProfileState.nextState(
          trialProfile({ premiumTrialEndDate: daysFromNow(3) }),
        );
        const emissions: (PremiumTrial | null)[] = [];
        const subscription = sut.premiumTrial$(userId).subscribe((v) => emissions.push(v));

        jest.advanceTimersByTime(3 * MS_PER_DAY);

        expect(emissions.map((t) => [t?.status, t?.daysRemaining])).toEqual([
          [PremiumTrialStatus.Active, 3],
          [PremiumTrialStatus.Active, 2],
          [PremiumTrialStatus.Active, 1],
          [PremiumTrialStatus.Ended, 0],
        ]);

        subscription.unsubscribe();
      });

      it("counts a long trial down to its end", () => {
        userBillingAccountProfileState.nextState(
          trialProfile({ premiumTrialEndDate: daysFromNow(200) }),
        );
        const emissions: (PremiumTrial | null)[] = [];
        const subscription = sut.premiumTrial$(userId).subscribe((v) => emissions.push(v));
        const hasPremium: boolean[] = [];
        const premiumSubscription = sut
          .hasPremiumFromAnySource$(userId)
          .subscribe((v) => hasPremium.push(v));

        jest.advanceTimersByTime(200 * MS_PER_DAY);

        expect(emissions.at(-1)).toMatchObject({
          status: PremiumTrialStatus.Ended,
          daysRemaining: 0,
        });
        expect(hasPremium.at(-1)).toBe(false);

        subscription.unsubscribe();
        premiumSubscription.unsubscribe();
      });

      it("catches up within an hour when the clock jumps ahead, as after the machine sleeps", () => {
        userBillingAccountProfileState.nextState(
          trialProfile({ premiumTrialEndDate: daysFromNow(10) }),
        );
        const emissions: (PremiumTrial | null)[] = [];
        const subscription = sut.premiumTrial$(userId).subscribe((v) => emissions.push(v));
        const hasPremium: boolean[] = [];
        const premiumSubscription = sut
          .hasPremiumFromAnySource$(userId)
          .subscribe((v) => hasPremium.push(v));

        // Timers do not run while a machine sleeps, so only the clock moves.
        jest.setSystemTime(now.getTime() + 12 * MS_PER_DAY);
        expect(emissions.map((t) => [t?.status, t?.daysRemaining])).toEqual([
          [PremiumTrialStatus.Active, 10],
        ]);

        jest.advanceTimersByTime(60 * 60 * 1000);

        expect(emissions.map((t) => [t?.status, t?.daysRemaining])).toEqual([
          [PremiumTrialStatus.Active, 10],
          [PremiumTrialStatus.Ended, 0],
        ]);
        expect(hasPremium).toEqual([true, false]);

        subscription.unsubscribe();
        premiumSubscription.unsubscribe();
      });

      it("emits null as soon as the user buys premium mid-trial", () => {
        userBillingAccountProfileState.nextState(trialProfile());
        const emissions: (PremiumTrial | null)[] = [];
        const subscription = sut.premiumTrial$(userId).subscribe((v) => emissions.push(v));

        userBillingAccountProfileState.nextState(trialProfile({ hasPremiumPersonally: true }));

        expect(emissions).toHaveLength(2);
        expect(emissions[0]?.status).toBe(PremiumTrialStatus.Active);
        expect(emissions[1]).toBeNull();

        subscription.unsubscribe();
      });
    });

    describe("setHasPremium", () => {
      it("keeps the stored trial end date when none is passed", async () => {
        const endDate = daysFromNow(12);
        userBillingAccountProfileState.nextState(trialProfile({ premiumTrialEndDate: endDate }));

        await sut.setHasPremium(true, false, userId);

        expect(await firstValueFrom(userBillingAccountProfileState.state$)).toEqual({
          hasPremiumPersonally: true,
          hasPremiumFromAnyOrganization: false,
          premiumTrialEndDate: endDate,
          premiumTrialStartDate: null,
        });
      });

      it("does not write when the premium fields are unchanged and no end date is stored", async () => {
        userBillingAccountProfileState.nextState({
          hasPremiumPersonally: false,
          hasPremiumFromAnyOrganization: false,
        });

        await sut.setHasPremium(false, false, userId);

        expect(userBillingAccountProfileState.nextMock).not.toHaveBeenCalled();
      });

      it("stores the trial end date a sync passes", async () => {
        userBillingAccountProfileState.nextState({
          hasPremiumPersonally: false,
          hasPremiumFromAnyOrganization: true,
        });
        const endDate = new Date(daysFromNow(30));

        await sut.setHasPremium(false, true, userId, { endDate, startDate: now });

        expect(await firstValueFrom(userBillingAccountProfileState.state$)).toEqual({
          hasPremiumPersonally: false,
          hasPremiumFromAnyOrganization: true,
          premiumTrialEndDate: endDate.toISOString(),
          premiumTrialStartDate: now.toISOString(),
        });
      });

      it("clears the trial end date when a sync reports no trial", async () => {
        userBillingAccountProfileState.nextState(trialProfile());

        await sut.setHasPremium(false, false, userId, null);

        expect(await firstValueFrom(sut.premiumTrial$(userId))).toBeNull();
        expect(await firstValueFrom(sut.hasPremiumFromAnySource$(userId))).toBe(false);
      });

      it("stores the trial end date when there is no state yet", async () => {
        userBillingAccountProfileState.nextState(null);
        const endDate = new Date(daysFromNow(30));

        await sut.setHasPremium(false, false, userId, { endDate, startDate: null });

        expect(await firstValueFrom(userBillingAccountProfileState.state$)).toEqual({
          hasPremiumPersonally: false,
          hasPremiumFromAnyOrganization: false,
          premiumTrialEndDate: endDate.toISOString(),
          premiumTrialStartDate: null,
        });
      });

      it("never reports no premium when a user in a trial leaves their organization", async () => {
        userBillingAccountProfileState.nextState({
          hasPremiumPersonally: false,
          hasPremiumFromAnyOrganization: true,
          premiumTrialEndDate: null,
        });
        const emissions: boolean[] = [];
        const subscription = sut
          .hasPremiumFromAnySource$(userId)
          .subscribe((v) => emissions.push(v));

        await sut.setHasPremium(false, false, userId, {
          endDate: new Date(daysFromNow(10)),
          startDate: null,
        });

        expect(emissions).toEqual([true]);
        expect((await firstValueFrom(sut.premiumTrial$(userId)))?.status).toBe(
          PremiumTrialStatus.Active,
        );
        subscription.unsubscribe();
      });
    });
  });
});
