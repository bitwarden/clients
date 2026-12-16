import { Injectable, OnDestroy } from "@angular/core";
import {
  combineLatest,
  distinctUntilChanged,
  filter,
  firstValueFrom,
  fromEvent,
  map,
  NEVER,
  Observable,
  of,
  pairwise,
  race,
  skip,
  Subject,
  switchMap,
  take,
  takeUntil,
  tap,
  timeout,
  TimeoutError,
  timer,
} from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { UserId } from "@bitwarden/common/types/guid";
import { DialogRef, ToastService } from "@bitwarden/components";

type AgentGateRequestBase<T> = {
  label: string; // logs only
  requestId?: number; // main's broker id; a re-send is ignored while the first is in flight
  enabled: Observable<boolean>; // waits for the first value; false refuses without touching the vault
  deadline: number; // epoch ms; bounds the unlock wait
  refused: T; // disabled, failures, account gone after unlock
  locked?: T; // still locked at the deadline; defaults to refused
  expired?: T; // deadline passed before handle(); defaults to refused
  expiredMessage?: string; // i18n key; toast when a request waited in the queue until its deadline
  // Answers without unlock or prompt when it returns a value. Runs after the re-send check, so the
  // answer is covered by the exactly-once guarantee below.
  refuseEarly?: () => Promise<T | undefined>;
  respond: (answer: T) => Promise<void>; // called exactly once per request
};

type UnlockedRequest<T> = AgentGateRequestBase<T> & {
  unlock: { requiredMessage: string; timeoutMessage?: string }; // i18n keys; no timeoutMessage = silent timeout
  handle: (userId: UserId, signal: AbortSignal) => Promise<T>; // aborted by cancelAll()
};

// Answers whether or not the vault is unlocked, so there is no unlock wait and no queue: the
// handler must open no dialog and read nothing the lock protects. userId is the active account,
// if there is one.
type OpenRequest<T> = AgentGateRequestBase<T> & {
  unlock?: undefined;
  handle: (userId: UserId | undefined, signal: AbortSignal) => Promise<T>;
};

export type AgentGateRequest<T> = UnlockedRequest<T> | OpenRequest<T>;

function isOpen<T>(request: AgentGateRequest<T>): request is OpenRequest<T> {
  return request.unlock == null;
}

const MINUTE_MS = 60 * 1000;

export const REMEMBER_DURATIONS = Object.freeze([
  { ms: 5 * MINUTE_MS, labelKey: "agentAccessRememberDuration5m" },
  { ms: 15 * MINUTE_MS, labelKey: "agentAccessRememberDuration15m" },
  { ms: 30 * MINUTE_MS, labelKey: "agentAccessRememberDuration30m" },
  { ms: 60 * MINUTE_MS, labelKey: "agentAccessRememberDuration1h" },
] as const);

export type RememberDurationMs = (typeof REMEMBER_DURATIONS)[number]["ms"];

export class RememberedApprovals {
  private readonly expiresAt = new Map<string, number>();

  // now must be monotonic (ms), so a wall-clock change cannot extend or shorten a grant.
  constructor(private readonly now: () => number) {}

  // A duration that is not one of the offered choices is not remembered.
  add(key: string, durationMs: number): void {
    if (!REMEMBER_DURATIONS.some((d) => d.ms === durationMs)) {
      return;
    }
    this.expiresAt.set(key, this.now() + durationMs);
  }

  has(key: string): boolean {
    const expiry = this.expiresAt.get(key);
    if (expiry == null) {
      return false;
    }
    if (this.now() >= expiry) {
      this.expiresAt.delete(key);
      return false;
    }
    return true;
  }

  clear(): void {
    this.expiresAt.clear();
  }
}

// Unlock, timed remembering and approval stages shared by the desktop agents.
@Injectable({ providedIn: "root" })
export class AgentRequestGate implements OnDestroy {
  // Each grant lasts the duration the user chose and is cleared on lock, account switch and destroy.
  // Callers namespace keys.
  readonly remembered: {
    has(key: string): boolean;
    add(key: string, durationMs: number): void;
    clear(): void;
  } = new RememberedApprovals(() => performance.now());

  // One handle() at a time across all requests, so dialogs never stack.
  private exclusiveQueue: Promise<unknown> = Promise.resolve();
  // Requests that started before the last cancelAll() are refused.
  private aborter = new AbortController();
  private inFlight = new Set<number>();
  private destroy$ = new Subject<void>();

  constructor(
    private authService: AuthService,
    private accountService: AccountService,
    private toastService: ToastService,
    private i18nService: I18nService,
    private logService: LogService,
  ) {
    this.authService.activeAccountStatus$
      .pipe(
        filter((status) => status !== AuthenticationStatus.Unlocked),
        takeUntil(this.destroy$),
      )
      .subscribe(() => this.remembered.clear());

    // Only a lock cancels: a request waiting for an unlock sees locked statuses before it starts.
    this.authService.activeAccountStatus$
      .pipe(
        pairwise(),
        filter(
          ([before, after]) =>
            before === AuthenticationStatus.Unlocked && after !== AuthenticationStatus.Unlocked,
        ),
        takeUntil(this.destroy$),
      )
      .subscribe(() => this.cancelAll());

    // Account switch is a lock boundary.
    this.accountService.activeAccount$
      .pipe(
        // activeAccount$ also re-emits when AccountInfo fields change.
        distinctUntilChanged((a, b) => a?.id === b?.id),
        skip(1),
        takeUntil(this.destroy$),
      )
      .subscribe({
        next: () => {
          this.logService.debug("Active account changed, clearing remembered agent approvals");
          this.remembered.clear();
          this.cancelAll();
        },
        error: (e: unknown) => {
          this.logService.error("Error in active account observable", e);
          this.remembered.clear();
          this.cancelAll();
        },
      });
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
    this.remembered.clear();
  }

  /** Closes the open prompt and refuses every request that is waiting or being asked. */
  cancelAll() {
    this.aborter.abort();
    this.aborter = new AbortController();
  }

  async run<T>(request: AgentGateRequest<T>): Promise<void> {
    const { requestId } = request;
    if (requestId != null) {
      if (this.inFlight.has(requestId)) {
        return;
      }
      this.inFlight.add(requestId);
    }
    let answer = request.refused;
    try {
      const early = request.refuseEarly == null ? undefined : await request.refuseEarly();
      answer = early ?? (await this.answer(request));
    } catch (error: unknown) {
      this.logService.error(`${request.label}: refusing after an error`, error);
    }
    try {
      await request.respond(answer);
    } catch (error: unknown) {
      this.logService.error(`${request.label}: failed to respond`, error);
    } finally {
      if (requestId != null) {
        this.inFlight.delete(requestId);
      }
    }
  }

  async confirm<R>(
    open: () => DialogRef<R>,
    deadline?: number,
    signal?: AbortSignal,
  ): Promise<R | undefined> {
    if (signal?.aborted) {
      return undefined;
    }
    ipc.platform.focusWindow();
    const dialogRef = open();
    const expired$ =
      deadline == null
        ? NEVER
        : timer(new Date(deadline)).pipe(
            tap(() => void dialogRef.close()),
            map((): undefined => undefined),
          );
    const cancelled$ =
      signal == null
        ? NEVER
        : fromEvent(signal, "abort").pipe(
            take(1),
            tap(() => void dialogRef.close()),
            map((): undefined => undefined),
          );
    return firstValueFrom(race(dialogRef.closed, expired$, cancelled$));
  }

  private async answer<T>(request: AgentGateRequest<T>): Promise<T> {
    // Taken before any wait, so a cancelAll() during the unlock wait still refuses this request.
    const { signal } = this.aborter;
    const enabled = await firstValueFrom(request.enabled.pipe(takeUntil(this.destroy$)), {
      defaultValue: false,
    });
    if (!enabled) {
      return request.refused;
    }

    if (isOpen(request)) {
      return this.withoutUnlock(request, signal);
    }

    let userId: UserId | undefined;
    try {
      userId = await this.unlockedUserId(request.unlock, request.deadline);
    } catch (error: unknown) {
      if (!(error instanceof TimeoutError)) {
        throw error;
      }
      if (request.unlock.timeoutMessage != null) {
        this.toastService.showToast({
          variant: "error",
          message: this.i18nService.t(request.unlock.timeoutMessage),
        });
      }
      return request.locked ?? request.refused;
    }

    if (userId == null) {
      this.logService.error(`${request.label}: no active account after unlock; refusing`);
      return request.refused;
    }
    return this.exclusively(async () => {
      if (signal.aborted) {
        return request.refused;
      }
      // A request queued past its deadline has no one waiting: don't decrypt or open a dialog,
      // but say so, or the request would vanish without a trace.
      if (Date.now() >= request.deadline) {
        if (request.expiredMessage != null) {
          this.toastService.showToast({
            variant: "error",
            message: this.i18nService.t(request.expiredMessage),
          });
        }
        return request.expired ?? request.refused;
      }
      return request.handle(userId, signal);
    });
  }

  private async withoutUnlock<T>(request: OpenRequest<T>, signal: AbortSignal): Promise<T> {
    if (signal.aborted || Date.now() >= request.deadline) {
      return signal.aborted ? request.refused : (request.expired ?? request.refused);
    }
    const account = await firstValueFrom(this.accountService.activeAccount$.pipe(take(1)));
    return request.handle(account?.id, signal);
  }

  private unlockedUserId(
    unlock: AgentGateRequest<unknown>["unlock"],
    deadline: number,
  ): Promise<UserId | undefined> {
    return firstValueFrom(
      combineLatest([
        this.authService.activeAccountStatus$,
        this.accountService.activeAccount$,
      ]).pipe(
        take(1),
        switchMap(([status, account]) => {
          if (status === AuthenticationStatus.Unlocked && account != null) {
            return of(account.id);
          }
          ipc.platform.focusWindow();
          this.toastService.showToast({
            variant: "info",
            message: this.i18nService.t(unlock.requiredMessage),
          });
          return this.authService.activeAccountStatus$.pipe(
            filter((s) => s === AuthenticationStatus.Unlocked),
            // First unlock only, or a later unlock replays an answered request.
            take(1),
            timeout({ first: new Date(deadline) }),
            // The active account may have switched during unlock.
            switchMap(() => this.accountService.activeAccount$.pipe(take(1))),
            map((a) => a?.id),
          );
        }),
        // Teardown refuses waiting requests rather than dropping them.
        takeUntil(this.destroy$),
      ),
    );
  }

  private exclusively<T>(handle: () => Promise<T>): Promise<T> {
    const result = this.exclusiveQueue.then(handle);
    this.exclusiveQueue = result.catch((): void => undefined);
    return result;
  }
}
