import { concat, defer, distinctUntilChanged, map, Observable, of, switchMap, timer } from "rxjs";

import { BILLING_DISK, StateProvider, UserKeyDefinition } from "@bitwarden/state";

import { UserId } from "../../../types/guid";
import {
  BillingAccountProfile,
  BillingAccountProfileStateService,
  PremiumTrial,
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
    // Derived from a single read of the stored profile, so a change to it can never surface as a
    // momentary wrong value between two separately-updating sources.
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
        return this.trialUntil$(new Date(paidOrEndTime)).pipe(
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
      map((profile) => trialEndTime(profile)),
      distinctUntilChanged(),
      switchMap((endTime) => (endTime == null ? of(null) : this.trialUntil$(new Date(endTime)))),
    );
  }

  async setHasPremium(
    hasPremiumPersonally: boolean,
    hasPremiumFromAnyOrganization: boolean,
    userId: UserId,
  ): Promise<void> {
    await this.stateProvider.getUser(userId, BILLING_ACCOUNT_PROFILE_KEY_DEFINITION).update(
      (state) => {
        return {
          // Keep the trial end date: login and push notifications call this without knowing it.
          ...state,
          hasPremiumPersonally: hasPremiumPersonally,
          hasPremiumFromAnyOrganization: hasPremiumFromAnyOrganization,
        };
      },
      {
        shouldUpdate: (state) =>
          state == null ||
          state.hasPremiumFromAnyOrganization !== hasPremiumFromAnyOrganization ||
          state.hasPremiumPersonally !== hasPremiumPersonally,
      },
    );
  }

  async setPremiumTrialEndDate(premiumTrialEndDate: Date | null, userId: UserId): Promise<void> {
    const endDate = premiumTrialEndDate?.toISOString() ?? null;
    await this.stateProvider.getUser(userId, BILLING_ACCOUNT_PROFILE_KEY_DEFINITION).update(
      (state) => {
        return {
          hasPremiumPersonally: state?.hasPremiumPersonally ?? false,
          hasPremiumFromAnyOrganization: state?.hasPremiumFromAnyOrganization ?? false,
          premiumTrialEndDate: endDate,
        };
      },
      {
        shouldUpdate: (state) => (state?.premiumTrialEndDate ?? null) !== endDate,
      },
    );
  }

  /**
   * Emits the trial for the given end date now, again each time the days remaining change, and a
   * last time when the trial ends.
   */
  private trialUntil$(endDate: Date): Observable<PremiumTrial> {
    return defer(() => {
      const msRemaining = endDate.getTime() - Date.now();
      if (msRemaining <= 0) {
        return of({ endDate, status: PremiumTrialStatus.Ended, daysRemaining: 0 });
      }

      const daysRemaining = Math.ceil(msRemaining / MS_PER_DAY);
      // Never more than one day, which also keeps the delay well inside the largest timeout a
      // JavaScript timer supports (about 24.8 days).
      const msUntilNextChange = msRemaining - (daysRemaining - 1) * MS_PER_DAY;

      return concat(
        of({ endDate, status: PremiumTrialStatus.Active, daysRemaining }),
        timer(msUntilNextChange).pipe(switchMap(() => this.trialUntil$(endDate))),
      );
    });
  }
}
