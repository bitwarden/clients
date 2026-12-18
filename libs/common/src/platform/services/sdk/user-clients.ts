import {
  BehaviorSubject,
  catchError,
  combineLatest,
  concatMap,
  defer,
  distinctUntilChanged,
  EMPTY,
  filter,
  map,
  merge,
  Observable,
  Subscription,
  switchMap,
  take,
  takeWhile,
  throwIfEmpty,
} from "rxjs";

import { AccountService } from "../../../auth/abstractions/account.service";
import { TokenService } from "../../../auth/abstractions/token.service";
import { UserId } from "../../../types/guid";
import { LogService } from "../../abstractions/log.service";
import { UserNotLoggedInError } from "../../abstractions/sdk/sdk.service";

import { UserClient } from "./user-client";

/** Whether a user has an access token, which is what makes the user logged in. */
type LoginState = { userId: UserId; loggedIn: boolean };

/**
 * The long-lived clients of the logged-in users: one {@link UserClient} per user, created on
 * login and disposed on logout.
 *
 * A user is logged in while their access token exists. Only users on the long-lived path get a
 * client.
 */
export class UserClients {
  private readonly clients$ = new BehaviorSubject<ReadonlyMap<UserId, UserClient>>(new Map());
  private accountWatch?: Subscription;

  /**
   * @param accountService Provides the accounts whose access tokens are followed
   * @param tokenServiceProvider Provides the access token of each account
   * @param isLongLived Whether a user is on the long-lived client path
   * @param createUserClient Creates the client object of a user who logs in
   * @param logService Receives the failures of the account watch
   */
  constructor(
    private readonly accountService: AccountService,
    private readonly tokenServiceProvider: () => TokenService,
    private readonly isLongLived: (userId: UserId) => Promise<boolean>,
    private readonly createUserClient: (userId: UserId) => UserClient,
    private readonly logService: LogService,
  ) {}

  /** Starts following the login state of every account. Calling it again has no effect. */
  init(): void {
    this.accountWatch ??= this.loginStates$()
      .pipe(concatMap((state) => this.onLoginStateChanged(state)))
      .subscribe();
  }

  /** The user's current {@link UserClient}, or `undefined` while the user has none. */
  get(userId: UserId): UserClient | undefined {
    return this.clients$.value.get(userId);
  }

  /** The user's current {@link UserClient}, or `undefined` while the user has none. */
  get$(userId: UserId): Observable<UserClient | undefined> {
    return this.clients$.pipe(
      map((clients) => clients.get(userId)),
      distinctUntilChanged(),
    );
  }

  /**
   * Emits the user's {@link UserClient} and completes. The object is added shortly after the
   * access token appears, so a user with a token waits for it. Errors with
   * {@link UserNotLoggedInError} if the user has no token, or loses it first.
   */
  waitForLoggedIn$(userId: UserId): Observable<UserClient> {
    return combineLatest([this.loggedIn$(userId), this.get$(userId)]).pipe(
      takeWhile(([loggedIn]) => loggedIn),
      map(([, client]) => client),
      filter((client): client is UserClient => client != null),
      take(1),
      throwIfEmpty(() => new UserNotLoggedInError(userId)),
    );
  }

  /**
   * Disposes the user's client. The object leaves the map before it is disposed, so a
   * `userClient$` that follows it completes first.
   */
  remove(userId: UserId): void {
    const client = this.get(userId);
    // Already removed, or never had a client: there is nothing to dispose.
    if (client == null) {
      return;
    }
    const clients = new Map(this.clients$.value);
    clients.delete(userId);
    this.clients$.next(clients);
    client.dispose();
  }

  /**
   * The logged-in state of every account, re-subscribed whenever the list of accounts changes, so
   * a removed account is no longer followed.
   */
  private loginStates$(): Observable<LoginState> {
    return this.accountService.accounts$.pipe(
      map((accounts) => Object.keys(accounts) as UserId[]),
      // Accounts also emit when account info changes. Only a different list of users needs the
      // token streams re-subscribed.
      distinctUntilChanged(sameUserIds),
      switchMap((userIds) => merge(...userIds.map((userId) => this.loginState$(userId)))),
    );
  }

  /** One account's logged-in state. A failing token stream stops following only that account. */
  private loginState$(userId: UserId): Observable<LoginState> {
    return this.loggedIn$(userId).pipe(
      map((loggedIn) => ({ userId, loggedIn })),
      catchError((e: unknown) => {
        this.logService.error(`Failed to watch the access token of user (${userId})`, e);
        return EMPTY;
      }),
    );
  }

  /** Never rejects, so a failure for one user does not stop the watch for the others. */
  private async onLoginStateChanged({ userId, loggedIn }: LoginState): Promise<void> {
    try {
      if (!loggedIn) {
        this.remove(userId);
        return;
      }
      if (await this.isLongLived(userId)) {
        this.add(userId);
      }
    } catch (e: unknown) {
      this.logService.error(`Failed to update the SDK client of user (${userId})`, e);
    }
  }

  private add(userId: UserId): void {
    if (this.clients$.value.has(userId)) {
      return;
    }
    const client = this.createUserClient(userId);
    this.clients$.next(new Map(this.clients$.value).set(userId, client));
  }

  private loggedIn$(userId: UserId): Observable<boolean> {
    return defer(() => this.tokenServiceProvider().hasAccessToken$(userId)).pipe(
      distinctUntilChanged(),
    );
  }
}

function sameUserIds(previous: UserId[], current: UserId[]): boolean {
  return previous.length === current.length && previous.every((id, i) => id === current[i]);
}
