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
  shareReplay,
  startWith,
  switchMap,
} from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import {
  BillingAccountProfileStateService,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { CipherId, UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { BILLING_DISK, StateProvider, UserKeyDefinition } from "@bitwarden/state";

import { PremiumTrialChipBerry } from "./premium-trial-chip-berry";
import {
  PremiumTrialTourStop,
  PremiumTrialProgressService,
} from "./premium-trial-progress.service";
import { PREMIUM_TRIAL_TOUR, PremiumTrialExploreCoachMark } from "./premium-trial-tour.service";
import { PREMIUM_TRIAL_WELCOME_SHOWN } from "./premium-trial-welcome.service";

/** The places in the extension that can carry the trial's teal dot. */
export const PremiumTrialBerry = Object.freeze({
  Chip: "chip",
  HealthTab: "healthTab",
  // Each feature's dot on an item's "..." button is cleared on its own.
  ShareViaLinkMoreOptions: "shareViaLinkMoreOptions",
  SendTab: "sendTab",
  AttachmentsMoreOptions: "attachmentsMoreOptions",
  /** On "Edit" in an item's "..." menu, the way to the item's attachments. */
  AttachmentsEdit: "attachmentsEdit",
  ArchiveMoreOptions: "archiveMoreOptions",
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

/** The coach marks that point at an item's "..." button, each of which leaves a dot there. */
export const PremiumTrialItemCoachMark = Object.freeze({
  ShareViaLink: PremiumTrialTourStop.ShareViaLink,
  FileAttachments: PremiumTrialExploreCoachMark.FileAttachments,
  Archive: PremiumTrialExploreCoachMark.Archive,
} as const);
export type PremiumTrialItemCoachMark =
  (typeof PremiumTrialItemCoachMark)[keyof typeof PremiumTrialItemCoachMark];

/** The dot each item coach mark leaves on the "..." button of the item it pointed at. */
export const ITEM_COACH_MARK_BERRIES: Record<PremiumTrialItemCoachMark, PremiumTrialBerry> = {
  [PremiumTrialItemCoachMark.ShareViaLink]: PremiumTrialBerry.ShareViaLinkMoreOptions,
  [PremiumTrialItemCoachMark.FileAttachments]: PremiumTrialBerry.AttachmentsMoreOptions,
  [PremiumTrialItemCoachMark.Archive]: PremiumTrialBerry.ArchiveMoreOptions,
};

/**
 * The item each item coach mark pointed at when it last opened for an account on this device.
 * Kept through logout like the rest of the trial's per-device state.
 */
export const PREMIUM_TRIAL_POINTED_ITEMS = new UserKeyDefinition<
  Partial<Record<PremiumTrialItemCoachMark, CipherId>>
>(BILLING_DISK, "premiumTrialPointedItems", {
  deserializer: (pointed) => pointed,
  clearOn: [],
});

/** The trial's dots that are due on an item's menu, and the item each "..." dot belongs on. */
export type PremiumTrialItemMenuDots = {
  due: ReadonlySet<PremiumTrialBerry>;
  pointed: Partial<Record<PremiumTrialItemCoachMark, CipherId>>;
};

/**
 * Decides where the reverse Premium trial's teal dots show.
 *
 * A dot marks the way back to something the user was pointed at: the chip once the welcome has
 * been shown, a tab or an item's "..." button once the coach mark for its feature has been shown,
 * and the item menu's "Edit" once the File attachments coach mark has been shown. Dots show one
 * step after another, not all at once: the next step's dots wait until the one before has gone.
 * A dot goes when the user selects what it sits on, or tries the feature.
 */
@Injectable({ providedIn: "root" })
export class PremiumTrialBerryService {
  private readonly accountService = inject(AccountService);
  private readonly billingAccountProfileStateService = inject(BillingAccountProfileStateService);
  private readonly cipherService = inject(CipherService);
  private readonly premiumTrialProgressService = inject(PremiumTrialProgressService);
  private readonly router = inject(Router);
  private readonly stateProvider = inject(StateProvider);

  /** One stream for each user, shared by every item's menu in the list. */
  private readonly itemMenuDotsByUser = new Map<UserId, Observable<PremiumTrialItemMenuDots>>();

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
    return this.due$(userId).pipe(map(firstDueStep), distinctUntilChanged(sameBerries));
  }

  /**
   * The dots that are due, grouped into the steps they are shown in, in order. A step holds the
   * dots of one feature, which show together.
   */
  private due$(userId: UserId): Observable<PremiumTrialBerry[][]> {
    return this.dueWithPointedItems$(userId).pipe(map(({ steps }) => steps));
  }

  /** The dots that are due, grouped into steps, with the item each item coach mark pointed at. */
  private dueWithPointedItems$(userId: UserId): Observable<{
    steps: PremiumTrialBerry[][];
    pointed: Partial<Record<PremiumTrialItemCoachMark, CipherId>>;
  }> {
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
              this.pointedItems$(userId),
            ]).pipe(
              map(([welcomeShown, tour, progress, cleared, { all, present: pointed }]) => {
                const pointedAt = (feature: PremiumTrialTourStop) =>
                  (tour?.shown.includes(feature) ?? false) && !progress[feature];
                const pointedAtItem = (coachMark: PremiumTrialItemCoachMark) =>
                  pointed[coachMark] != null && !progress[coachMark];
                const attachmentsPointedAt =
                  all[PremiumTrialItemCoachMark.FileAttachments] != null &&
                  !progress[PremiumTrialItemCoachMark.FileAttachments];
                const steps: PremiumTrialBerry[][] = [
                  welcomeShown ? [PremiumTrialBerry.Chip] : [],
                  pointedAt(PremiumTrialTourStop.Health) ? [PremiumTrialBerry.HealthTab] : [],
                  pointedAtItem(PremiumTrialItemCoachMark.ShareViaLink)
                    ? [PremiumTrialBerry.ShareViaLinkMoreOptions]
                    : [],
                  pointedAt(PremiumTrialTourStop.SendFiles) ? [PremiumTrialBerry.SendTab] : [],
                  attachmentsPointedAt
                    ? [
                        ...(pointedAtItem(PremiumTrialItemCoachMark.FileAttachments)
                          ? [PremiumTrialBerry.AttachmentsMoreOptions]
                          : []),
                        PremiumTrialBerry.AttachmentsEdit,
                      ]
                    : [],
                  pointedAtItem(PremiumTrialItemCoachMark.Archive)
                    ? [PremiumTrialBerry.ArchiveMoreOptions]
                    : [],
                ];
                return {
                  steps: steps.map((step) =>
                    step.filter((berry) => !(cleared ?? []).includes(berry)),
                  ),
                  pointed,
                };
              }),
            )
          : of({ steps: [] as PremiumTrialBerry[][], pointed: {} }),
      ),
    );
  }

  /**
   * Records the item an item coach mark is pointing at, which brings in its dots. A coach mark that
   * opens again points at the item then on top, and its dot follows.
   */
  async pointAt(
    userId: UserId,
    coachMark: PremiumTrialItemCoachMark,
    itemId: CipherId,
  ): Promise<void> {
    await this.stateProvider
      .getUser(userId, PREMIUM_TRIAL_POINTED_ITEMS)
      .update((pointed) => ({ ...pointed, [coachMark]: itemId }), {
        shouldUpdate: (pointed) => pointed?.[coachMark] !== itemId,
      });
  }

  /** The dots due on items' menus now, with the item each "..." dot belongs on. */
  itemMenuDots$(userId: UserId): Observable<PremiumTrialItemMenuDots> {
    let dots$ = this.itemMenuDotsByUser.get(userId);
    if (dots$ == null) {
      dots$ = this.dueWithPointedItems$(userId).pipe(
        map(({ steps, pointed }) => ({ due: firstDueStep(steps), pointed })),
        shareReplay({ bufferSize: 1, refCount: true }),
      );
      this.itemMenuDotsByUser.set(userId, dots$);
    }
    return dots$;
  }

  /**
   * The items the item coach marks pointed at (`all`), and those still in the vault, neither
   * deleted nor archived (`present`). A "..." dot whose item is gone has nowhere to show, and is
   * dropped rather than moved to another item. Only the ids and dates are read; nothing is
   * decrypted.
   */
  private pointedItems$(userId: UserId): Observable<{
    all: Partial<Record<PremiumTrialItemCoachMark, CipherId>>;
    present: Partial<Record<PremiumTrialItemCoachMark, CipherId>>;
  }> {
    return combineLatest([
      this.stateProvider.getUser(userId, PREMIUM_TRIAL_POINTED_ITEMS).state$,
      this.cipherService.ciphers$(userId),
    ]).pipe(
      map(([pointed, ciphers]) => ({
        all: pointed ?? {},
        present: Object.fromEntries(
          Object.entries(pointed ?? {}).filter(([, itemId]) => {
            const cipher = ciphers?.[itemId as CipherId];
            return cipher != null && cipher.deletedDate == null && cipher.archivedDate == null;
          }),
        ),
      })),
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
   * Only a dot that is due is cleared, even if it waits behind an earlier step. A visit to the tab
   * before its coach mark has been shown must not use up the dot the coach mark will leave behind.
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

/** Gives the trial chip its teal dot. */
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

function firstDueStep(steps: PremiumTrialBerry[][]): ReadonlySet<PremiumTrialBerry> {
  return new Set(steps.find((step) => step.length > 0) ?? []);
}

function sameBerries(
  a: ReadonlySet<PremiumTrialBerry>,
  b: ReadonlySet<PremiumTrialBerry>,
): boolean {
  return a.size === b.size && [...a].every((berry) => b.has(berry));
}
