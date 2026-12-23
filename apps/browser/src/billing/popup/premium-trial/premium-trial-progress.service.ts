import { inject, Injectable } from "@angular/core";
import {
  combineLatest,
  distinctUntilChanged,
  map,
  Observable,
  of,
  shareReplay,
  switchMap,
  tap,
} from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { WhoCanAccessType } from "@bitwarden/common/tools/models/send-who-can-access-type";
import { SendService } from "@bitwarden/common/tools/send/services/send.service.abstraction";
import { SendType } from "@bitwarden/common/tools/send/types/send-type";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import {
  CipherViewLike,
  CipherViewLikeUtils,
} from "@bitwarden/common/vault/utils/cipher-view-like-utils";
import { SendPolicyService } from "@bitwarden/send-ui";
import { BILLING_DISK, StateProvider, UserKeyDefinition } from "@bitwarden/state";

import { HealthAccessService } from "../../../dirt/health/popup/services/health-access.service";

/** Which of the trial's premium features the user has tried. */
export type PremiumTrialProgress = {
  /** The user has run a Health scan of their vault. */
  health: boolean;
  /** The user has created a link that shares a vault item. */
  shareViaLink: boolean;
  /** The user has created a Send that carries a file. */
  sendFiles: boolean;
  /** The user has attached a file to an item. One of the hub's "Explore more" features. */
  fileAttachments: boolean;
  /** The user has archived an item. One of the hub's "Explore more" features. */
  archive: boolean;
  /** The user has an item with an authenticator key, so Bitwarden generates codes for it. */
  verificationCodes: boolean;
};

/** The top premium features, in the order the trial introduces them. */
export const PremiumTrialTourStop = Object.freeze({
  Health: "health",
  ShareViaLink: "shareViaLink",
  SendFiles: "sendFiles",
} as const);
export type PremiumTrialTourStop = (typeof PremiumTrialTourStop)[keyof typeof PremiumTrialTourStop];

/** The part of the progress this service remembers itself. Health keeps its own record. */
export type PremiumTrialFeaturesTried = Omit<PremiumTrialProgress, "health">;

// Typed against the record, so a feature added to it and left out here does not compile.
const REMEMBERED: Record<keyof PremiumTrialFeaturesTried, true> = {
  shareViaLink: true,
  sendFiles: true,
  fileAttachments: true,
  archive: true,
  verificationCodes: true,
};
const REMEMBERED_FEATURES = Object.keys(REMEMBERED) as (keyof PremiumTrialFeaturesTried)[];

/**
 * The features an account has been seen to have tried on this device. Remembered so a feature
 * stays "Completed" after the link, Send, attachment or archived item that proved it is deleted,
 * expires or is restored, and kept through logout like the rest of the trial's per-device state.
 * A record written before a feature was tracked has no entry for it.
 */
export const PREMIUM_TRIAL_FEATURES_TRIED = new UserKeyDefinition<
  Partial<PremiumTrialFeaturesTried>
>(BILLING_DISK, "premiumTrialFeaturesTried", {
  deserializer: (tried) => tried,
  clearOn: [],
});

/**
 * Works out which premium features a user in a reverse Premium trial has tried.
 *
 * Nothing is recorded at the moment a feature is used. Instead the user's own data is read for
 * the evidence: a Health scan that has been run, a Send that shares an item, a Send that carries a
 * file, an item with an attachment, an archived item, an item with an authenticator key. That
 * keeps the trial out of the code of the features themselves, and counts a feature tried in
 * another window or on another device once its data has synced.
 *
 * Sends are read in their Protected Data form, and items from the vault's decrypted list. Only the
 * type of each Send is read, and whether an item has attachments, an archived date or an
 * authenticator key. The authenticator key itself stays encrypted.
 */
@Injectable({ providedIn: "root" })
export class PremiumTrialProgressService {
  private readonly accountService = inject(AccountService);
  private readonly cipherService = inject(CipherService);
  private readonly configService = inject(ConfigService);
  private readonly healthAccessService = inject(HealthAccessService);
  private readonly logService = inject(LogService);
  private readonly sendPolicyService = inject(SendPolicyService);
  private readonly sendService = inject(SendService);
  private readonly stateProvider = inject(StateProvider);

  /**
   * The top features this user can open, in order. Health and sharing by link each have their own
   * feature flag, and Health its own organization rules, all separate from the trial. Each Send
   * feature is offered only when the Send policy allows its type. Sharing by link creates an item
   * Send that opens without a password, so it is also left out when the policy requires one. A
   * feature the user cannot open is not suggested to them.
   */
  availableFeatures$(userId: UserId): Observable<PremiumTrialTourStop[]> {
    return combineLatest([
      this.healthAccessService.healthEnabled$(userId),
      this.configService.getFeatureFlag$(FeatureFlag.PM34203TemporaryItemSharing),
      this.sendPolicyService.disableSend$,
      this.sendPolicyService.allowedSendTypes$,
      this.sendPolicyService.whoCanAccess$,
    ]).pipe(
      map(([healthEnabled, sharingEnabled, disableSend, allowedSendTypes, whoCanAccess]) => [
        ...(healthEnabled ? [PremiumTrialTourStop.Health] : []),
        ...(sharingEnabled &&
        !disableSend &&
        allowedSendTypes.includes(SendType.Item) &&
        whoCanAccess !== WhoCanAccessType.PasswordProtected
          ? [PremiumTrialTourStop.ShareViaLink]
          : []),
        ...(!disableSend && allowedSendTypes.includes(SendType.File)
          ? [PremiumTrialTourStop.SendFiles]
          : []),
      ]),
    );
  }

  /** One stream for each user, shared by the hub, the tour and anything else that watches. */
  private readonly progressByUser = new Map<UserId, Observable<PremiumTrialProgress>>();

  /**
   * Emits the user's progress, and again whenever it changes. While subscribed, anything newly
   * seen is remembered for the account.
   */
  progress$(userId: UserId): Observable<PremiumTrialProgress> {
    let progress$ = this.progressByUser.get(userId);
    if (progress$ == null) {
      progress$ = this.watchProgress(userId);
      this.progressByUser.set(userId, progress$);
    }
    return progress$;
  }

  private watchProgress(userId: UserId): Observable<PremiumTrialProgress> {
    const triedState = this.stateProvider.getUser(userId, PREMIUM_TRIAL_FEATURES_TRIED);

    // Sends are only loaded for the active account.
    const sends$ = this.accountService.activeAccount$.pipe(
      switchMap((account) => (account?.id === userId ? this.sendService.sends$ : of([]))),
    );
    const seen$ = combineLatest([sends$, this.cipherService.cipherListViews$(userId)]).pipe(
      map(([sends, views]): PremiumTrialFeaturesTried => {
        const items: CipherViewLike[] = views ?? [];
        return {
          shareViaLink: sends.some((send) => send.type === SendType.Item),
          sendFiles: sends.some((send) => send.type === SendType.File),
          // An organization's item may carry someone else's attachment, and its attachments come
          // from the organization's plan. The archived date is each user's own.
          fileAttachments: items.some(
            (item) => item.organizationId == null && CipherViewLikeUtils.hasAttachments(item),
          ),
          archive: items.some((item) => CipherViewLikeUtils.isArchived(item)),
          // An organization that provides verification codes gives them without the trial.
          verificationCodes: items.some(
            (item) => !item.organizationUseTotp && !!CipherViewLikeUtils.getLogin(item)?.totp,
          ),
        };
      }),
    );

    return combineLatest([
      triedState.state$,
      seen$,
      this.healthAccessService.hasRunHealthScan$(userId),
    ]).pipe(
      map(([remembered, seen, health]): PremiumTrialProgress => {
        const tried = (feature: keyof PremiumTrialFeaturesTried) =>
          (remembered?.[feature] ?? false) || seen[feature];
        return {
          health,
          shareViaLink: tried("shareViaLink"),
          sendFiles: tried("sendFiles"),
          fileAttachments: tried("fileAttachments"),
          archive: tried("archive"),
          verificationCodes: tried("verificationCodes"),
        };
      }),
      distinctUntilChanged(
        (a, b) =>
          a.health === b.health &&
          REMEMBERED_FEATURES.every((feature) => a[feature] === b[feature]),
      ),
      // Remembering is beside the stream, not in it: a write that fails must not take the
      // progress away from the hub or the trial-ended prompt.
      tap((progress) => void this.remember(userId, progress)),
      // Every watcher of this user shares one reading of their items and Sends, and one writer.
      shareReplay({ bufferSize: 1, refCount: true }),
    );
  }

  /** Adds anything newly tried to what is remembered for the account. */
  private async remember(userId: UserId, progress: PremiumTrialProgress): Promise<void> {
    try {
      await this.stateProvider.getUser(userId, PREMIUM_TRIAL_FEATURES_TRIED).update(
        (current): PremiumTrialFeaturesTried => ({
          shareViaLink: (current?.shareViaLink ?? false) || progress.shareViaLink,
          sendFiles: (current?.sendFiles ?? false) || progress.sendFiles,
          fileAttachments: (current?.fileAttachments ?? false) || progress.fileAttachments,
          archive: (current?.archive ?? false) || progress.archive,
          verificationCodes: (current?.verificationCodes ?? false) || progress.verificationCodes,
        }),
        {
          shouldUpdate: (current) =>
            REMEMBERED_FEATURES.some((feature) => progress[feature] && !current?.[feature]),
        },
      );
    } catch (error) {
      this.logService.error("The Premium trial's progress could not be remembered.", error);
    }
  }
}
