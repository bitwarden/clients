import { inject, Injectable } from "@angular/core";
import { NavigationEnd, Router } from "@angular/router";
import {
  combineLatest,
  concatMap,
  defer,
  distinctUntilChanged,
  filter,
  firstValueFrom,
  map,
  Observable,
  of,
  startWith,
  switchMap,
} from "rxjs";

import { PremiumTrialChipBerry } from "@bitwarden/angular/billing/components/premium-trial";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import {
  BillingAccountProfileStateService,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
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
  HealthTab: "healthTab",
  SendTab: "sendTab",
  ImportItems: "importItems",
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
 * shown, the Send tab and "Create Send" once theirs has. Dots show one step after another, not all
 * at once: the next step's dots wait until the one before has gone. A dot goes when the user
 * selects what it sits on, or tries the feature. Import items' dot also goes once the vault has
 * items, since a user with items never sees the empty vault it sits on.
 */
@Injectable({ providedIn: "root" })
export class PremiumTrialBerryService {
  private readonly accountService = inject(AccountService);
  private readonly billingAccountProfileStateService = inject(BillingAccountProfileStateService);
  private readonly cipherService = inject(CipherService);
  private readonly premiumTrialProgressService = inject(PremiumTrialProgressService);
  private readonly router = inject(Router);
  private readonly stateProvider = inject(StateProvider);

  /**
   * Clears a tab's dot when the active user arrives on that tab: the one the popup opens on, then
   * each one they move to. For the popup's tabs to subscribe to while they show.
   */
  readonly clearTabBerriesOnVisit$: Observable<void> = defer(() =>
    combineLatest([
      this.accountService.activeAccount$.pipe(getUserId),
      this.router.events.pipe(
        filter((event) => event instanceof NavigationEnd),
        map((event) => event.urlAfterRedirects),
        startWith(this.router.url),
      ),
    ]),
  ).pipe(concatMap(([userId, url]) => this.clearForUrl(userId, url)));

  /**
   * The dots to show this user now: those of the first step, in the order the user is taken through
   * the Premium features, that still has one due. Empty for anyone not in a running trial.
   */
  visible$(userId: UserId): Observable<ReadonlySet<PremiumTrialBerry>> {
    return this.due$(userId).pipe(
      map((steps) => new Set(steps.find((step) => step.length > 0) ?? [])),
      distinctUntilChanged(sameBerries),
    );
  }

  /**
   * The dots that are due, grouped into the steps they are shown in, in order. A step holds the
   * dots that show together.
   */
  private due$(userId: UserId): Observable<PremiumTrialBerry[][]> {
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
              this.hasItems$(userId),
            ]).pipe(
              map(([welcomeShown, tour, progress, cleared, hasItems]) => {
                const pointedAt = (feature: PremiumTrialTourStop) =>
                  (tour?.shown.includes(feature) ?? false) && !progress[feature];
                const steps: PremiumTrialBerry[][] = [
                  welcomeShown ? [PremiumTrialBerry.Chip, PremiumTrialBerry.ImportItems] : [],
                  pointedAt(PremiumTrialTourStop.Health) ? [PremiumTrialBerry.HealthTab] : [],
                  pointedAt(PremiumTrialTourStop.SendFiles) ? [PremiumTrialBerry.SendTab] : [],
                ];
                const done = (berry: PremiumTrialBerry) =>
                  (cleared ?? []).includes(berry) ||
                  (berry === PremiumTrialBerry.ImportItems && hasItems);
                return steps.map((step) => step.filter((berry) => !done(berry)));
              }),
            )
          : of([]),
      ),
    );
  }

  /**
   * Whether the user's vault holds an item that is neither deleted nor archived, as the vault's
   * own empty state counts them. Only the dates are read; nothing is decrypted.
   */
  private hasItems$(userId: UserId): Observable<boolean> {
    return this.cipherService.ciphers$(userId).pipe(
      map((ciphers) =>
        Object.values(ciphers ?? {}).some(
          (cipher) => cipher.deletedDate == null && cipher.archivedDate == null,
        ),
      ),
      distinctUntilChanged(),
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
  private async clearForUrl(userId: UserId, url: string): Promise<void> {
    const berry = tabBerryForUrl(url);
    if (berry == null) {
      return;
    }
    const due = (await firstValueFrom(this.due$(userId))).flat();
    if (due.includes(berry)) {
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

function sameBerries(
  a: ReadonlySet<PremiumTrialBerry>,
  b: ReadonlySet<PremiumTrialBerry>,
): boolean {
  return a.size === b.size && [...a].every((berry) => b.has(berry));
}
