import {
  BehaviorSubject,
  combineLatest,
  concatMap,
  defaultIfEmpty,
  distinctUntilChanged,
  filter,
  firstValueFrom,
  from,
  ignoreElements,
  map,
  merge,
  Observable,
  of,
  switchMap,
  timeout,
} from "rxjs";

import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { MessageSender } from "@bitwarden/common/platform/messaging";
import { StateProvider } from "@bitwarden/common/platform/state";
import { CipherId, UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { RevealedCipherService } from "@bitwarden/common/vault/abstractions/revealed-cipher.service";
import { CipherData } from "@bitwarden/common/vault/models/data/cipher.data";
import { Cipher } from "@bitwarden/common/vault/models/domain/cipher";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { RestrictedCipherPolicy } from "@bitwarden/common/vault/utils/restricted-cipher-policy";
import type { RevealableCiphers } from "@bitwarden/vault";

import { PAM_REFRESH_LEASES } from "./lease-messages";
import {
  LEASED_CIPHERS,
  LeasedCipherEntry,
  liveLeasedCiphers,
  liveLeases$,
} from "./leased-cipher.state";

/** How long a reveal waits for the background to write the user's leases. */
const REFRESH_WAIT_MS = 10_000;

/** A revealed view and the end of its lease, in ms. */
type Entry = { view: CipherView; endsAt: number };

/**
 * Serves the leased copies that the background's `PamLeaseRefreshService` keeps in session memory
 * state. Each process decrypts them into its own memory. The worker and the popup each run one.
 *
 * A leased cipher has no copy until the user first uses it on this device, since the server audits
 * each fetch as a use. {@link revealable$} names every leased cipher, used or not, and
 * {@link getOrReveal} fetches one.
 */
export class BrowserRevealedCipherService implements RevealedCipherService, RevealableCiphers {
  /** Null until the first decryption ends, so a new process does not read an empty map. */
  private readonly entries$ = new BehaviorSubject<ReadonlyMap<
    UserId,
    ReadonlyMap<CipherId, Entry>
  > | null>(null);

  /** The ciphers being revealed in this process, by user. */
  private readonly inFlight$ = new BehaviorSubject<ReadonlyMap<UserId, ReadonlySet<CipherId>>>(
    new Map(),
  );

  /** Each reveal in flight, by user and cipher, so concurrent callers share one fetch. */
  private readonly pending = new Map<string, Promise<CipherView | null>>();

  constructor(
    private readonly stateProvider: StateProvider,
    authService: AuthService,
    private readonly cipherService: CipherService,
    private readonly messageSender: MessageSender,
    private readonly logService: LogService,
  ) {
    // A root singleton, so the subscription never ends. A user who leaves Unlocked drops out here,
    // which clears that user's views in this process; `clearOn` clears the shared copies.
    authService.authStatuses$
      .pipe(
        map(unlockedUserIds),
        distinctUntilChanged((a, b) => a.join() === b.join()),
        switchMap((userIds) =>
          combineLatest(
            userIds.map((userId) =>
              liveLeases$(this.stateProvider, userId).pipe(
                concatMap(async (live) => [userId, await this.decryptAll(userId, live)] as const),
              ),
            ),
          ).pipe(defaultIfEmpty([])),
        ),
      )
      .subscribe((pairs) => this.entries$.next(new Map(pairs)));
  }

  revealed$(userId: UserId): Observable<ReadonlyMap<CipherId, CipherView>> {
    return this.entries$.pipe(
      filter((all) => all != null),
      map((all) => {
        const nowMs = Date.now();
        const views = new Map<CipherId, CipherView>();
        all.get(userId)?.forEach((entry, cipherId) => {
          if (entry.endsAt > nowMs) {
            views.set(cipherId, entry.view);
          }
        });
        return views;
      }),
      distinctUntilChanged(
        (a, b) => a.size === b.size && [...a].every(([id, view]) => b.get(id) === view),
      ),
    );
  }

  /** The ciphers under a live lease, whether or not their copy is fetched yet. */
  revealable$(userId: UserId): Observable<ReadonlySet<CipherId>> {
    return liveLeases$(this.stateProvider, userId).pipe(
      map((live) => new Set(Object.keys(live) as CipherId[])),
      distinctUntilChanged((a, b) => a.size === b.size && [...a].every((id) => b.has(id))),
    );
  }

  /** The ciphers this process is revealing now, until their view is ready or the reveal fails. */
  revealing$(userId: UserId): Observable<ReadonlySet<CipherId>> {
    return this.inFlight$.pipe(
      map((all) => all.get(userId) ?? new Set<CipherId>()),
      distinctUntilChanged((a, b) => a.size === b.size && [...a].every((id) => b.has(id))),
    );
  }

  isRevealed(userId: UserId, cipherId: CipherId): boolean {
    return this.get(userId, cipherId) != null;
  }

  get(userId: UserId, cipherId: CipherId): CipherView | undefined {
    const entry = this.entries$.value?.get(userId)?.get(cipherId);
    return entry != null && entry.endsAt > Date.now() ? entry.view : undefined;
  }

  async getOrReveal(userId: UserId, cipherId: CipherId): Promise<CipherView | null> {
    const live = this.get(userId, cipherId);
    if (live != null) {
      return live;
    }
    return this.reveal(userId, cipherId);
  }

  async refresh(userId: UserId, cipherId: CipherId): Promise<void> {
    await this.requestRefresh(userId, cipherId);
  }

  /**
   * Opening an item is a use, so this fetches its copy while it is leased, including a lease that
   * starts while the item is open.
   */
  displayView$(userId: UserId, storedView: CipherView): Observable<CipherView> {
    if (!RestrictedCipherPolicy.isRestricted(storedView)) {
      return of(storedView);
    }
    const cipherId = storedView.id as CipherId;
    // Read off the state, not the decrypted views, which lag a write and would fetch twice.
    const reveal$ = liveLeases$(this.stateProvider, userId).pipe(
      map((live) => live[cipherId] != null && live[cipherId].cipher == null),
      distinctUntilChanged(),
      filter((unused) => unused),
      concatMap(() => from(this.reveal(userId, cipherId))),
      ignoreElements(),
    );
    const view$ = this.revealed$(userId).pipe(
      map((revealed) => revealed.get(cipherId) ?? storedView),
      distinctUntilChanged(),
    );
    return merge(reveal$, view$);
  }

  /**
   * Asks the background for the cipher's copy and returns its view. Each fetch is audited as a use,
   * so callers that ask while one is in flight share it.
   */
  private reveal(userId: UserId, cipherId: CipherId): Promise<CipherView | null> {
    const key = `${userId}/${cipherId}`;
    const pending = this.pending.get(key);
    if (pending != null) {
      return pending;
    }
    const reveal = this.fetchView(userId, cipherId).finally(() => this.pending.delete(key));
    this.pending.set(key, reveal);
    return reveal;
  }

  /**
   * Counts as revealing until this process's views hold the cipher too, so a reader never falls
   * back to the restricted copy in between.
   */
  private async fetchView(userId: UserId, cipherId: CipherId): Promise<CipherView | null> {
    this.track(userId, cipherId, true);
    try {
      await this.requestRefresh(userId, cipherId);
      const view = await this.readView(userId, cipherId);
      if (view != null) {
        await firstValueFrom(
          this.revealed$(userId).pipe(
            filter((revealed) => revealed.has(cipherId)),
            timeout({ first: REFRESH_WAIT_MS, with: () => of(null) }),
          ),
        );
      }
      return view;
    } finally {
      this.track(userId, cipherId, false);
    }
  }

  private track(userId: UserId, cipherId: CipherId, revealing: boolean): void {
    const userInFlight = new Set(this.inFlight$.value.get(userId));
    if (revealing) {
      userInFlight.add(cipherId);
    } else {
      userInFlight.delete(cipherId);
    }
    this.inFlight$.next(new Map(this.inFlight$.value).set(userId, userInFlight));
  }

  /** Asks the background to re-read the leases, then waits for its write or gives up. */
  private async requestRefresh(userId: UserId, cipherId: CipherId): Promise<void> {
    const sentAt = Date.now();
    const written = firstValueFrom(
      this.stateProvider.getUser(userId, LEASED_CIPHERS).state$.pipe(
        filter((state) => (state?.refreshedAt ?? 0) >= sentAt),
        timeout({ first: REFRESH_WAIT_MS, with: () => of(null) }),
      ),
    );
    this.messageSender.send(PAM_REFRESH_LEASES, { userId, cipherId });
    await written;
  }

  /** Reads the copy from state, since the decrypted entries can lag the write by a tick. */
  private async readView(userId: UserId, cipherId: CipherId): Promise<CipherView | null> {
    const state = await firstValueFrom(this.stateProvider.getUser(userId, LEASED_CIPHERS).state$);
    const entry = liveLeasedCiphers(state?.leases, Date.now())[cipherId];
    return entry?.cipher == null
      ? null
      : ((await this.decrypt(userId, cipherId, entry.cipher, entry.notAfter))?.view ?? null);
  }

  private async decryptAll(
    userId: UserId,
    live: Record<string, LeasedCipherEntry>,
  ): Promise<ReadonlyMap<CipherId, Entry>> {
    const entries = await Promise.all(
      Object.entries(live).map(async ([cipherId, { cipher, notAfter }]) => {
        const decrypted =
          cipher == null
            ? null
            : await this.decrypt(userId, cipherId as CipherId, cipher, notAfter);
        return decrypted == null ? null : ([cipherId as CipherId, decrypted] as const);
      }),
    );
    return new Map(entries.filter((entry) => entry != null));
  }

  /** Only a full view of the requested cipher; anything else is dropped. */
  private async decrypt(
    userId: UserId,
    cipherId: CipherId,
    cipher: CipherData,
    notAfter: string,
  ): Promise<Entry | null> {
    try {
      const view = await this.cipherService.decrypt(new Cipher(cipher), userId);
      if (view?.id !== cipherId || view.partial !== false) {
        return null;
      }
      return { view, endsAt: Date.parse(notAfter) };
    } catch (error) {
      this.logService.error(`[PAM] Failed to decrypt a leased cipher: ${error}`);
      return null;
    }
  }
}

function unlockedUserIds(statuses: Record<UserId, AuthenticationStatus>): UserId[] {
  return (Object.keys(statuses ?? {}) as UserId[])
    .filter((userId) => statuses[userId] === AuthenticationStatus.Unlocked)
    .sort();
}
