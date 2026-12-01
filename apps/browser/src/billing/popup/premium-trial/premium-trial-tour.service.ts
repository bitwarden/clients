import { inject, Injectable } from "@angular/core";
import { combineLatest, distinctUntilChanged, firstValueFrom, map, Observable } from "rxjs";

import {
  BillingAccountProfileStateService,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { UserId } from "@bitwarden/common/types/guid";
import { BILLING_DISK, StateProvider, UserKeyDefinition } from "@bitwarden/state";

import { PremiumTrialFeature, PremiumTrialProgressService } from "./premium-trial-progress.service";

/** Where an account has got to in the tour of the trial's top features, on this device. */
export type PremiumTrialTourState = {
  /** Set when an import succeeds during the trial, which is when the tour begins. */
  started: boolean;
  /** The stops whose coach mark has been shown. A coach mark is shown once. */
  shown: PremiumTrialFeature[];
};

/**
 * Kept on disk because the popup is rebuilt each time it opens, and through logout so signing out
 * and back in does not replay the tour.
 */
export const PREMIUM_TRIAL_TOUR = new UserKeyDefinition<PremiumTrialTourState>(
  BILLING_DISK,
  "premiumTrialTour",
  {
    deserializer: (tour) => tour,
    clearOn: [],
  },
);

/**
 * Decides which stop of the reverse Premium trial tour is due: a coach mark for Health, then for
 * sharing an item by link, then for sending a file.
 *
 * The tour begins when an import succeeds. Each stop becomes due once the feature before it has
 * been tried, is shown once, and never comes back on its own.
 */
@Injectable({ providedIn: "root" })
export class PremiumTrialTourService {
  private readonly billingAccountProfileStateService = inject(BillingAccountProfileStateService);
  private readonly premiumTrialProgressService = inject(PremiumTrialProgressService);
  private readonly stateProvider = inject(StateProvider);

  /** Begins the tour for a user in a running trial. Does nothing for anyone else, or twice. */
  async start(userId: UserId): Promise<void> {
    const trial = await firstValueFrom(
      this.billingAccountProfileStateService.premiumTrial$(userId),
    );
    if (trial?.status !== PremiumTrialStatus.Active) {
      return;
    }
    await this.tourState(userId).update((tour) => ({ shown: tour?.shown ?? [], started: true }), {
      shouldUpdate: (tour) => !tour?.started,
    });
  }

  /**
   * The stop whose coach mark should be shown now, or `null`: the first feature the user can open
   * and has not tried, unless its coach mark was already shown.
   */
  dueStop$(userId: UserId): Observable<PremiumTrialFeature | null> {
    return combineLatest([
      this.billingAccountProfileStateService.premiumTrial$(userId),
      this.tourState(userId).state$,
      this.premiumTrialProgressService.availableFeatures$(userId),
      this.premiumTrialProgressService.progress$(userId),
    ]).pipe(
      map(([trial, tour, available, progress]) => {
        if (trial?.status !== PremiumTrialStatus.Active || !tour?.started) {
          return null;
        }
        const next = available.find((feature) => !progress[feature]);
        return next == null || tour.shown.includes(next) ? null : next;
      }),
      distinctUntilChanged(),
    );
  }

  /** Records that a stop's coach mark was put on screen, so it is not shown again. */
  async markShown(userId: UserId, stop: PremiumTrialFeature): Promise<void> {
    await this.tourState(userId).update(
      (tour) => ({ started: tour?.started ?? false, shown: [...(tour?.shown ?? []), stop] }),
      { shouldUpdate: (tour) => !tour?.shown.includes(stop) },
    );
  }

  private tourState(userId: UserId) {
    return this.stateProvider.getUser(userId, PREMIUM_TRIAL_TOUR);
  }
}
