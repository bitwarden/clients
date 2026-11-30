import { Observable } from "rxjs";

import { UserId } from "../../../types/guid";

export type BillingAccountProfile = {
  hasPremiumPersonally: boolean;
  hasPremiumFromAnyOrganization: boolean;
  /**
   * ISO 8601 date the user's reverse Premium trial ends or ended. Absent or `null` when the user
   * was not given a trial.
   */
  premiumTrialEndDate?: string | null;
};

export const PremiumTrialStatus = Object.freeze({
  /** The trial end date is in the future: the trial grants premium access. */
  Active: "active",
  /** The trial end date has passed and the user has no other source of premium. */
  Ended: "ended",
} as const);
export type PremiumTrialStatus = (typeof PremiumTrialStatus)[keyof typeof PremiumTrialStatus];

/**
 * The state of a user's reverse Premium trial: a time-boxed grant of premium access given to some
 * new Free accounts, with no payment method.
 */
export type PremiumTrial = {
  endDate: Date;
  status: PremiumTrialStatus;
  /** Days left in the trial, rounded up. `0` once the trial has ended. */
  daysRemaining: number;
};

export abstract class BillingAccountProfileStateService {
  /**
   * Emits `true` when the user's account has been granted premium from any of the
   * organizations it is a member of. Otherwise, emits `false`
   */
  abstract hasPremiumFromAnyOrganization$(userId: UserId): Observable<boolean>;

  /**
   * Emits `true` when the user's account has an active premium subscription at the
   * individual user level
   */
  abstract hasPremiumPersonally$(userId: UserId): Observable<boolean>;

  /**
   * Emits `true` when the user can use premium features: either `hasPremiumPersonally` or
   * `hasPremiumFromAnyOrganization` is `true`, or the user is in an active reverse Premium trial.
   *
   * Use this to gate features. To decide whether to offer an upgrade, use
   * {@link hasPremiumFromPaidOrOrganization$} instead, so the offer stays visible during a trial.
   */
  abstract hasPremiumFromAnySource$(userId: UserId): Observable<boolean>;

  /**
   * Emits `true` when either `hasPremiumPersonally` or `hasPremiumFromAnyOrganization` is `true`.
   * A reverse Premium trial does not count.
   *
   * Use this to decide whether the user still has something to buy (upgrade badges and prompts).
   * To gate features, use {@link hasPremiumFromAnySource$}.
   */
  abstract hasPremiumFromPaidOrOrganization$(userId: UserId): Observable<boolean>;

  /**
   * Emits the user's reverse Premium trial, or `null` when there is nothing to show: the user was
   * not given a trial, or has premium personally or from an organization, which takes precedence.
   *
   * Emits again when the days remaining change and when the trial ends, without waiting for a sync.
   */
  abstract premiumTrial$(userId: UserId): Observable<PremiumTrial | null>;

  /**
   * Sets the user's premium status fields upon every full sync, either from their personal
   * subscription to premium, or an organization they're a part of that grants them premium.
   * Leaves the stored reverse Premium trial end date as it is.
   */
  abstract setHasPremium(
    hasPremiumPersonally: boolean,
    hasPremiumFromAnyOrganization: boolean,
    userId: UserId,
  ): Promise<void>;

  /**
   * Sets the date the user's reverse Premium trial ends, upon every full sync. Pass `null` when the
   * server reports no trial. Leaves the stored premium status fields as they are.
   */
  abstract setPremiumTrialEndDate(premiumTrialEndDate: Date | null, userId: UserId): Promise<void>;
}
