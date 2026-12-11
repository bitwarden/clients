import { inject, Injectable } from "@angular/core";
import {
  combineLatest,
  distinctUntilChanged,
  firstValueFrom,
  map,
  Observable,
  of,
  switchMap,
} from "rxjs";

import { PremiumTrialChipBerry } from "@bitwarden/angular/billing/components/premium-trial";
import {
  BillingAccountProfileStateService,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { UserId } from "@bitwarden/common/types/guid";
import { BILLING_DISK, StateProvider, UserKeyDefinition } from "@bitwarden/state";

import {
  PremiumTrialTourStop,
  PremiumTrialProgressService,
} from "./premium-trial-progress.service";
import { PREMIUM_TRIAL_TOUR } from "./premium-trial-tour.service";
import { PREMIUM_TRIAL_WELCOME_SHOWN } from "./premium-trial-welcome.service";

/** The places in the extension that can carry the trial's teal dot. */
export const PremiumTrialBerry = Object.freeze({
  Chip: "chip",
  ImportItems: "importItems",
  HealthTab: "healthTab",
  SendTab: "sendTab",
  CreateSend: "createSend",
} as const);
export type PremiumTrialBerry = (typeof PremiumTrialBerry)[keyof typeof PremiumTrialBerry];

/**
 * The dots an account has cleared on this device by selecting what they sat on. Kept on disk
 * because the popup is rebuilt each time it opens, and through logout like the rest of the trial's
 * per-device state.
 */
export const PREMIUM_TRIAL_BERRIES_CLEARED = new UserKeyDefinition<PremiumTrialBerry[]>(
  BILLING_DISK,
  "premiumTrialBerriesCleared",
  {
    deserializer: (cleared) => cleared,
    clearOn: [],
  },
);

/**
 * Decides where the reverse Premium trial's teal dots show.
 *
 * A dot marks the way back to something the user was pointed at: the chip and the empty vault's
 * "Import items" once the welcome has been shown, the Health tab once its coach mark has been
 * shown, the Send tab and "Create Send" once theirs has. It goes when the user selects what it
 * sits on, or tries the feature.
 */
@Injectable({ providedIn: "root" })
export class PremiumTrialBerryService {
  private readonly billingAccountProfileStateService = inject(BillingAccountProfileStateService);
  private readonly premiumTrialProgressService = inject(PremiumTrialProgressService);
  private readonly stateProvider = inject(StateProvider);

  /** The dots to show this user now. Empty for anyone not in a running trial. */
  visible$(userId: UserId): Observable<ReadonlySet<PremiumTrialBerry>> {
    // The trial is checked first: this is subscribed on every page of the popup for every user,
    // and the user's progress reads their items and Sends, which only a running trial needs.
    return this.billingAccountProfileStateService.premiumTrial$(userId).pipe(
      map((trial) => trial?.status === PremiumTrialStatus.Active),
      distinctUntilChanged(),
      switchMap((active) =>
        active
          ? combineLatest([
              this.stateProvider.getUser(userId, PREMIUM_TRIAL_WELCOME_SHOWN).state$,
              this.stateProvider.getUser(userId, PREMIUM_TRIAL_TOUR).state$,
              this.premiumTrialProgressService.progress$(userId),
              this.stateProvider.getUser(userId, PREMIUM_TRIAL_BERRIES_CLEARED).state$,
            ]).pipe(
              map(([welcomeShown, tour, progress, cleared]) => {
                const pointedAt = (feature: PremiumTrialTourStop) =>
                  (tour?.shown.includes(feature) ?? false) && !progress[feature];
                const due: PremiumTrialBerry[] = [
                  ...(welcomeShown ? [PremiumTrialBerry.Chip, PremiumTrialBerry.ImportItems] : []),
                  ...(pointedAt(PremiumTrialTourStop.Health) ? [PremiumTrialBerry.HealthTab] : []),
                  ...(pointedAt(PremiumTrialTourStop.SendFiles)
                    ? [PremiumTrialBerry.SendTab, PremiumTrialBerry.CreateSend]
                    : []),
                ];
                return due.filter((berry) => !(cleared ?? []).includes(berry));
              }),
            )
          : of([] as PremiumTrialBerry[]),
      ),
      distinctUntilChanged((a, b) => {
        if (a.length !== b.length) {
          return false;
        }
        return a.every((berry, i) => berry === b[i]);
      }),
      map((berries) => new Set(berries)),
    );
  }

  /** Clears a dot for good, when the user selects what it sits on. */
  async clear(userId: UserId, berry: PremiumTrialBerry): Promise<void> {
    await this.stateProvider
      .getUser(userId, PREMIUM_TRIAL_BERRIES_CLEARED)
      .update((cleared) => [...(cleared ?? []), berry], {
        shouldUpdate: (cleared) => !(cleared ?? []).includes(berry),
      });
  }

  /**
   * Clears a tab's dot when the user arrives on that tab. Selecting the tab is the usual way
   * there, and arriving another way, such as from the trial hub, is as good.
   *
   * Only a dot that is showing is cleared. A visit to the tab before its coach mark has been shown
   * must not use up the dot the coach mark will leave behind.
   */
  async clearForUrl(userId: UserId, url: string): Promise<void> {
    const berry = tabBerryForUrl(url);
    if (berry == null) {
      return;
    }
    const visible = await firstValueFrom(this.visible$(userId));
    if (visible.has(berry)) {
      await this.clear(userId, berry);
    }
  }
}

function tabBerryForUrl(url: string): PremiumTrialBerry | undefined {
  if (url.startsWith("/tabs/health")) {
    return PremiumTrialBerry.HealthTab;
  }
  if (url.startsWith("/tabs/send")) {
    return PremiumTrialBerry.SendTab;
  }
  return undefined;
}

/** Gives the shared trial chip its teal dot in the browser extension. */
export class BrowserPremiumTrialChipBerry implements PremiumTrialChipBerry {
  private readonly premiumTrialBerryService = inject(PremiumTrialBerryService);

  visible$(userId: UserId): Observable<boolean> {
    return this.premiumTrialBerryService
      .visible$(userId)
      .pipe(map((berries) => berries.has(PremiumTrialBerry.Chip)));
  }

  clear(userId: UserId): Promise<void> {
    return this.premiumTrialBerryService.clear(userId, PremiumTrialBerry.Chip);
  }
}
