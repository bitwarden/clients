import { inject, Injectable } from "@angular/core";
import {
  combineLatest,
  distinctUntilChanged,
  map,
  Observable,
  of,
  shareReplay,
  switchMap,
} from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { SendService } from "@bitwarden/common/tools/send/services/send.service.abstraction";
import { SendType } from "@bitwarden/common/tools/send/types/send-type";
import { UserId } from "@bitwarden/common/types/guid";
import { BILLING_DISK, StateProvider, UserKeyDefinition } from "@bitwarden/state";

import { HealthAccessService } from "../../../dirt/health/popup/services/health-access.service";

/** Which of the trial's top premium features the user has tried. */
export type PremiumTrialProgress = {
  /** The user has run a Health scan of their vault. */
  health: boolean;
  /** The user has created a link that shares a vault item. */
  shareViaLink: boolean;
  /** The user has created a Send that carries a file. */
  sendFiles: boolean;
};

/** The top premium features, in the order the trial introduces them. */
export const PremiumTrialFeature = Object.freeze({
  Health: "health",
  ShareViaLink: "shareViaLink",
  SendFiles: "sendFiles",
} as const);
export type PremiumTrialFeature = (typeof PremiumTrialFeature)[keyof typeof PremiumTrialFeature];

/** The part of the progress this service remembers itself. Health keeps its own record. */
export type PremiumTrialFeaturesTried = Pick<PremiumTrialProgress, "shareViaLink" | "sendFiles">;

/**
 * The features an account has been seen to have tried on this device. Remembered so a feature
 * stays "Completed" after the link or Send that proved it is deleted or expires, and kept through
 * logout like the rest of the trial's per-device state.
 */
export const PREMIUM_TRIAL_FEATURES_TRIED = new UserKeyDefinition<PremiumTrialFeaturesTried>(
  BILLING_DISK,
  "premiumTrialFeaturesTried",
  {
    deserializer: (tried) => tried,
    clearOn: [],
  },
);

/**
 * Works out which top premium features a user in a reverse Premium trial has tried.
 *
 * Nothing is recorded at the moment a feature is used. Instead the user's own data is read for
 * the evidence: a Health scan that has been run, a Send that shares an item, a Send that carries a
 * file. That keeps the trial out of the code of the features themselves, and counts a feature
 * tried in another window or on another device once its Send has synced. Only the type of each
 * Send is read, from its Protected Data form; nothing is decrypted.
 */
@Injectable({ providedIn: "root" })
export class PremiumTrialProgressService {
  private readonly accountService = inject(AccountService);
  private readonly configService = inject(ConfigService);
  private readonly healthAccessService = inject(HealthAccessService);
  private readonly sendService = inject(SendService);
  private readonly stateProvider = inject(StateProvider);

  /**
   * The top features this user can open, in order. Health and sharing by link each have their own
   * feature flag, and Health its own organization rules, all separate from the trial. A feature
   * the user cannot open is not suggested to them.
   */
  availableFeatures$(userId: UserId): Observable<PremiumTrialFeature[]> {
    return combineLatest([
      this.healthAccessService.healthEnabled$(userId),
      this.configService.getFeatureFlag$(FeatureFlag.PM34203TemporaryItemSharing),
    ]).pipe(
      map(([healthEnabled, sharingEnabled]) => [
        ...(healthEnabled ? [PremiumTrialFeature.Health] : []),
        ...(sharingEnabled ? [PremiumTrialFeature.ShareViaLink] : []),
        PremiumTrialFeature.SendFiles,
      ]),
    );
  }

  /**
   * Emits the user's progress, and again whenever it changes. While subscribed, anything newly
   * seen is remembered for the account.
   */
  progress$(userId: UserId): Observable<PremiumTrialProgress> {
    const triedState = this.stateProvider.getUser(userId, PREMIUM_TRIAL_FEATURES_TRIED);

    // Sends are only loaded for the active account.
    const seen$ = this.accountService.activeAccount$.pipe(
      switchMap((account) => (account?.id === userId ? this.sendService.sends$ : of([]))),
      map((sends): PremiumTrialFeaturesTried => ({
        shareViaLink: sends.some((send) => send.type === SendType.Item),
        sendFiles: sends.some((send) => send.type === SendType.File),
      })),
    );

    return combineLatest([
      triedState.state$,
      seen$,
      this.healthAccessService.hasRunHealthScan$(userId),
    ]).pipe(
      switchMap(async ([remembered, seen, health]) => {
        const tried: PremiumTrialFeaturesTried = {
          shareViaLink: (remembered?.shareViaLink ?? false) || seen.shareViaLink,
          sendFiles: (remembered?.sendFiles ?? false) || seen.sendFiles,
        };
        if (
          tried.shareViaLink !== (remembered?.shareViaLink ?? false) ||
          tried.sendFiles !== (remembered?.sendFiles ?? false)
        ) {
          await triedState.update(() => tried);
        }
        return { health, ...tried };
      }),
      distinctUntilChanged(
        (a, b) =>
          a.health === b.health && a.shareViaLink === b.shareViaLink && a.sendFiles === b.sendFiles,
      ),
      shareReplay({ bufferSize: 1, refCount: true }),
    );
  }
}
