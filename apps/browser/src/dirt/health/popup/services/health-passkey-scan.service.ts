import { inject, Injectable } from "@angular/core";
import {
  BehaviorSubject,
  catchError,
  combineLatest,
  concatMap,
  debounceTime,
  defer,
  EMPTY,
  firstValueFrom,
  map,
  merge,
  Observable,
  of,
  Subject,
  switchMap,
} from "rxjs";

import { VaultHealthReportStatus } from "@bitwarden/common/dirt/vault-health/models";
import { PasskeyOpportunityService } from "@bitwarden/common/dirt/vault-health/services";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { filterOutNullish } from "@bitwarden/common/vault/utils/observable-utilities";

import { classifyPasskeyFailure, PasskeyFailure } from "./passkey-failure";

/** A sync rewrites many ciphers across several ticks; a burst is collapsed into one check. */
const VAULT_CHANGE_DEBOUNCE_MS = 300;

/**
 * Decides *when* the Health views recheck passkey opportunities;
 * {@link PasskeyOpportunityService} owns *what* they are.
 *
 * Separate from `HealthScanService` because the two have different costs: a
 * health scan does a breach lookup per login and so runs once, while a passkey
 * check is a local match against a cached directory and so simply reruns on
 * every vault change. That keeps the list current when the user comes back
 * from adding a passkey to an item.
 *
 * Cold and scoped to the subscriber, like `HealthScanService`. Nothing here
 * throws: a failure arrives as a published `error` status.
 */
@Injectable({ providedIn: "root" })
export class HealthPasskeyScanService {
  private readonly cipherService = inject(CipherService);
  private readonly passkeyOpportunityService = inject(PasskeyOpportunityService);
  private readonly logService = inject(LogService);
  private readonly configService = inject(ConfigService);

  /**
   * Whether the passkeys category is released. Its list is built on the popup vault's
   * `bit-table-v2` list, so it also waits for that (VFO1).
   */
  readonly enabled$: Observable<boolean> = combineLatest([
    this.configService.getFeatureFlag$(FeatureFlag.PM35248_BrowserPasskeyReport),
    this.configService.getFeatureFlag$(FeatureFlag.VFO1Foundation),
  ]).pipe(map(([passkeys, vfo1]) => passkeys && vfo1));

  /** Per user, because this service outlives an account switch. */
  private readonly retries = new Map<UserId, Subject<void>>();

  /** Per user, why the last check failed; null while it has not. */
  private readonly failures = new Map<UserId, BehaviorSubject<PasskeyFailure | null>>();

  /**
   * Why the passkey check last failed, or null. `retried` is set when the user asked to try
   * again and it failed again, so the views can say so.
   */
  failure$(userId: UserId): Observable<PasskeyFailure | null> {
    return this.failureFor(userId).asObservable();
  }

  /** Checks now, then again on every vault change, until the caller unsubscribes. */
  keepPasskeysCurrent$(userId: UserId): Observable<void> {
    return merge(of(false), this.retriesFor(userId).pipe(map(() => true))).pipe(
      // A retry starts over and fetches the directory again, since a failed
      // fetch is the likeliest reason to retry.
      switchMap((reloadDirectory) =>
        this.cipherService.cipherViews$(userId).pipe(
          // cipherViews$ can emit null while decryption is still running.
          filterOutNullish(),
          debounceTime(VAULT_CHANGE_DEBOUNCE_MS),
          concatMap((ciphers, index) =>
            defer(async () => {
              const retried = reloadDirectory && index === 0;
              await this.passkeyOpportunityService.findPasskeyOpportunities(ciphers, userId, {
                reloadDirectory: retried,
              });
              await this.recordOutcome(userId, retried);
            }),
          ),
          catchError((error: unknown) => {
            this.logService.error("Passkey opportunity pipeline failed", error);
            this.failureFor(userId).next({
              kind: classifyPasskeyFailure(error),
              retried: reloadDirectory,
            });
            return EMPTY;
          }),
        ),
      ),
    );
  }

  /** Requests another check with a fresh directory. Only `userId`'s subscribed pipeline reacts. */
  retry(userId: UserId): void {
    this.retriesFor(userId).next();
  }

  /** Publishes why the check just run failed, or clears the failure if it succeeded. */
  private async recordOutcome(userId: UserId, retried: boolean): Promise<void> {
    const state = await firstValueFrom(
      this.passkeyOpportunityService.getPasskeyOpportunities$(userId),
    );
    this.failureFor(userId).next(
      state.status === VaultHealthReportStatus.Error
        ? { kind: classifyPasskeyFailure(), retried }
        : null,
    );
  }

  private failureFor(userId: UserId): BehaviorSubject<PasskeyFailure | null> {
    let failure = this.failures.get(userId);
    if (failure == null) {
      failure = new BehaviorSubject<PasskeyFailure | null>(null);
      this.failures.set(userId, failure);
    }
    return failure;
  }

  private retriesFor(userId: UserId): Subject<void> {
    let retry = this.retries.get(userId);
    if (retry == null) {
      retry = new Subject<void>();
      this.retries.set(userId, retry);
    }
    return retry;
  }
}
