import {
  concat,
  defer,
  distinctUntilChanged,
  ignoreElements,
  map,
  Observable,
  of,
  repeat,
  switchMap,
  takeWhile,
  timer,
} from "rxjs";

import { BILLING_DISK, StateProvider, UserKeyDefinition } from "@bitwarden/state";

import { UserId } from "../../../types/guid";
import {
  BillingAccountProfile,
  BillingAccountProfileStateService,
  PremiumTrial,
  PremiumTrialDates,
  PremiumTrialStatus,
} from "../../abstractions";

export const BILLING_ACCOUNT_PROFILE_KEY_DEFINITION = new UserKeyDefinition<BillingAccountProfile>(
  BILLING_DISK,
  "accountProfile",
  {
    deserializer: (billingAccountProfile) => billingAccountProfile,
    clearOn: ["logout"],
  },
);

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * The longest the trial countdown waits before looking at the clock again. Timers pause while a
 * machine sleeps, so a longer wait could leave the days remaining stale after it wakes.
 */
const MAX_TRIAL_RECHECK_MS = 60 * 60 * 1000;

function hasPaidOrOrganizationPremium(profile: BillingAccountProfile | null): boolean {
  return profile?.hasPremiumFromAnyOrganization === true || profile?.hasPremiumPersonally === true;
}

/**
 * The end of the user's reverse Premium trial as epoch milliseconds, or `null` when there is no
 * trial to show.
 *
 * Premium the user pays for, or gets from an organization, takes precedence over the trial. A
 * purchase reaches the stored profile by push notification before the next sync clears the trial
 * end date, so the precedence is applied here as well as on the server.
 */
function trialEndTime(profile: BillingAccountProfile | null): number | null {
  if (profile?.premiumTrialEndDate == null || hasPaidOrOrganizationPremium(profile)) {
    return null;
  }
  const endTime = new Date(profile.premiumTrialEndDate).getTime();
  return Number.isNaN(endTime) ? null : endTime;
}

/**
 * The length of the user's reverse Premium trial in days, rounded to the nearest day, or `null`
 * when the start date is missing or the dates do not describe a trial of at least a day.
 */
function trialLengthDays(profile: BillingAccountProfile | null): number | null {
  if (profile?.premiumTrialStartDate == null || profile.premiumTrialEndDate == null) {
    return null;
  }
  const start = new Date(profile.premiumTrialStartDate).getTime();
  const end = new Date(profile.premiumTrialEndDate).getTime();
  const days = Math.round((end - start) / MS_PER_DAY);
  return Number.isNaN(days) || days < 1 ? null : days;
}

export class DefaultBillingAccountProfileStateService implements BillingAccountProfileStateService {
  constructor(private readonly stateProvider: StateProvider) {}

  hasPremiumFromAnyOrganization$(userId: UserId): Observable<boolean> {
    return this.stateProvider
      .getUser(userId, BILLING_ACCOUNT_PROFILE_KEY_DEFINITION)
      .state$.pipe(map((profile) => !!profile?.hasPremiumFromAnyOrganization));
  }

  hasPremiumPersonally$(userId: UserId): Observable<boolean> {
    return this.stateProvider
      .getUser(userId, BILLING_ACCOUNT_PROFILE_KEY_DEFINITION)
      .state$.pipe(map((profile) => !!profile?.hasPremiumPersonally));
  }

  hasPremiumFromAnySource$(userId: UserId): Observable<boolean> {
    // Derived from a single read of the stored profile, which a sync writes in one update.
    return this.stateProvider.getUser(userId, BILLING_ACCOUNT_PROFILE_KEY_DEFINITION).state$.pipe(
      map((profile): true | number | null =>
        hasPaidOrOrganizationPremium(profile) ? true : trialEndTime(profile),
      ),
      distinctUntilChanged(),
      switchMap((paidOrEndTime) => {
        if (paidOrEndTime === true) {
          return of(true);
        }
        if (paidOrEndTime == null) {
          return of(false);
        }
        return this.trialUntil$(new Date(paidOrEndTime), null).pipe(
          map((trial) => trial.status === PremiumTrialStatus.Active),
        );
      }),
      distinctUntilChanged(),
    );
  }

  hasPremiumFromPaidOrOrganization$(userId: UserId): Observable<boolean> {
    return this.stateProvider
      .getUser(userId, BILLING_ACCOUNT_PROFILE_KEY_DEFINITION)
      .state$.pipe(map((profile) => hasPaidOrOrganizationPremium(profile)));
  }

  premiumTrial$(userId: UserId): Observable<PremiumTrial | null> {
    return this.stateProvider.getUser(userId, BILLING_ACCOUNT_PROFILE_KEY_DEFINITION).state$.pipe(
      map((profile) => ({ endTime: trialEndTime(profile), lengthDays: trialLengthDays(profile) })),
      distinctUntilChanged((a, b) => a.endTime === b.endTime && a.lengthDays === b.lengthDays),
      switchMap(({ endTime, lengthDays }) =>
        endTime == null ? of(null) : this.trialUntil$(new Date(endTime), lengthDays),
      ),
      distinctUntilChanged(
        (a, b) =>
          a?.endDate.getTime() === b?.endDate.getTime() &&
          a?.status === b?.status &&
          a?.daysRemaining === b?.daysRemaining &&
          a?.lengthDays === b?.lengthDays,
      ),
    );
  }

  async setHasPremium(
    hasPremiumPersonally: boolean,
    hasPremiumFromAnyOrganization: boolean,
    userId: UserId,
    premiumTrial?: PremiumTrialDates | null,
  ): Promise<void> {
    // Login and push notifications call this without knowing the trial dates, so they are only
    // replaced when they are passed.
    const endDate = (state: BillingAccountProfile | null): string | null =>
      premiumTrial === undefined
        ? (state?.premiumTrialEndDate ?? null)
        : (premiumTrial?.endDate.toISOString() ?? null);
    const startDate = (state: BillingAccountProfile | null): string | null =>
      premiumTrial === undefined
        ? (state?.premiumTrialStartDate ?? null)
        : (premiumTrial?.startDate?.toISOString() ?? null);
    await this.stateProvider.getUser(userId, BILLING_ACCOUNT_PROFILE_KEY_DEFINITION).update(
      (state) => {
        return {
          hasPremiumPersonally: hasPremiumPersonally,
          hasPremiumFromAnyOrganization: hasPremiumFromAnyOrganization,
          premiumTrialEndDate: endDate(state),
          premiumTrialStartDate: startDate(state),
        };
      },
      {
        shouldUpdate: (state) =>
          state == null ||
          state.hasPremiumFromAnyOrganization !== hasPremiumFromAnyOrganization ||
          state.hasPremiumPersonally !== hasPremiumPersonally ||
          (state.premiumTrialEndDate ?? null) !== endDate(state) ||
          (state.premiumTrialStartDate ?? null) !== startDate(state),
      },
    );
  }

  /**
   * Emits the trial for the given end date now, again each time the days remaining change, and a
   * last time when the trial ends.
   */
  private trialUntil$(endDate: Date, lengthDays: number | null): Observable<PremiumTrial> {
    return defer(() => {
      const msRemaining = endDate.getTime() - Date.now();
      if (msRemaining <= 0) {
        return of({ endDate, status: PremiumTrialStatus.Ended, daysRemaining: 0, lengthDays });
      }

      const daysRemaining = Math.ceil(msRemaining / MS_PER_DAY);
      const msUntilNextChange = msRemaining - (daysRemaining - 1) * MS_PER_DAY;
      const msUntilRecheck = Math.min(msUntilNextChange, MAX_TRIAL_RECHECK_MS);

      return concat(
        of({ endDate, status: PremiumTrialStatus.Active, daysRemaining, lengthDays }),
        timer(msUntilRecheck).pipe(ignoreElements()),
      );
    }).pipe(
      repeat(),
      takeWhile((trial) => trial.status === PremiumTrialStatus.Active, true),
    );
  }
}
