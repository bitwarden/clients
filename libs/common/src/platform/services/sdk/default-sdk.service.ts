import {
  BehaviorSubject,
  combineLatest,
  concat,
  concatMap,
  defer,
  Observable,
  share,
  shareReplay,
  ReplaySubject,
  timer,
  map,
  distinctUntilChanged,
  tap,
  switchMap,
  catchError,
  takeWhile,
  throwIfEmpty,
  firstValueFrom,
  filter,
  of,
  mergeMap,
  distinct,
  NEVER,
  takeUntil,
  take,
} from "rxjs";

// This import has been flagged as unallowed for this class. It may be involved in a circular dependency loop.
// eslint-disable-next-line no-restricted-imports
import { KeyService, KdfConfigService } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import { EncString } from "@bitwarden/legacy-crypto";
import { PerfTrackGroup } from "@bitwarden/logging";
import { ManagedSettingsService } from "@bitwarden/managed-settings";
import {
  PasswordManagerClient,
  ClientSettings,
  TokenProvider,
  UnsignedSharedKey,
  WrappedAccountCryptographicState,
  Kdf,
  V2UpgradeToken,
} from "@bitwarden/sdk-internal";

import { ApiService } from "../../../abstractions/api.service";
import { AccountInfo, AccountService } from "../../../auth/abstractions/account.service";
import { TokenService } from "../../../auth/abstractions/token.service";
import { FeatureFlag } from "../../../enums/feature-flag.enum";
import { AccountCryptographicStateService } from "../../../key-management/account-cryptography/account-cryptographic-state.service";
import { JsWasmStateBridge } from "../../../key-management/state-bridge";
import { V2UpgradeTokenStateService } from "../../../key-management/upgrade-token/abstractions/v2-upgrade-token-state.service.abstraction";
import { OrganizationId, UserId } from "../../../types/guid";
import { AppIdService } from "../../abstractions/app-id.service";
import { ConfigService } from "../../abstractions/config/config.service";
import { Environment, EnvironmentService } from "../../abstractions/environment.service";
import { LogService } from "../../abstractions/log.service";
import { PlatformUtilsService } from "../../abstractions/platform-utils.service";
import { SdkClientFactory } from "../../abstractions/sdk/sdk-client-factory";
import { SdkLoadService } from "../../abstractions/sdk/sdk-load.service";
import {
  asUuid,
  SdkClientUnavailableError,
  SdkService,
  SdkUnlockRequest,
  toSdkDevice,
  UserNotLoggedInError,
} from "../../abstractions/sdk/sdk.service";
import { compareValues } from "../../misc/compare-values";
import { Rc } from "../../misc/reference-counting/rc";
import { StateProvider } from "../../state";
import { toSdkFeatureFlags } from "../config/default-config.service";

import { initializeClientManagedState } from "./client-managed-state";
import { UserClient } from "./user-client";

/**
 * A token provider that exposes the access token to the SDK.
 */
class JsTokenProvider implements TokenProvider {
  constructor(
    private apiServiceProvider: () => ApiService,
    private userId?: UserId,
  ) {}

  async get_access_token(): Promise<string | undefined> {
    if (this.userId == null) {
      return undefined;
    }

    return await this.apiServiceProvider().getActiveBearerToken(this.userId);
  }
}

const LIFETIME_TRACK_GROUP = PerfTrackGroup.Sdk;
const LIFETIME_TRACK = "Lifetime";
const CRYPTO_TRACK_GROUP = PerfTrackGroup.Unlock;
const CRYPTO_TRACK = "Crypto";

export class DefaultSdkService implements SdkService {
  private sdkClientCache = new Map<UserId, Observable<Rc<PasswordManagerClient>>>();

  /**
   * The long-lived client of each logged-in user. A user has one while their access token exists
   * and the rollout flag is on.
   */
  private users$ = new BehaviorSubject<ReadonlyMap<UserId, UserClient>>(new Map());
  /** The rollout flag, read once per user and kept for the life of the service. */
  private longLivedFlags = new Map<UserId, Promise<boolean>>();
  private initialized = false;

  client$ = this.environmentService.environment$.pipe(
    concatMap(async (env) => {
      await SdkLoadService.Ready;
      const settings = await this.toSettings(env);
      const managedSettings = await firstValueFrom(this.managedSettingsService.client$);
      const client = await this.sdkClientFactory.createSdkClient(
        new JsTokenProvider(this.apiServiceProvider),
        settings,
        managedSettings,
      );
      await this.loadFeatureFlags(client);
      return client;
    }),
    shareReplay({ refCount: true, bufferSize: 1 }),
  );

  version$ = this.client$.pipe(
    map((client) => client.version()),
    catchError(() => "Unsupported"),
  );

  constructor(
    private sdkClientFactory: SdkClientFactory,
    private environmentService: EnvironmentService,
    private platformUtilsService: PlatformUtilsService,
    protected accountService: AccountService,
    private kdfConfigServiceProvider: () => KdfConfigService,
    protected keyServiceProvider: () => KeyService,
    private accountCryptographyStateServiceProvider: () => AccountCryptographicStateService,
    private apiServiceProvider: () => ApiService,
    protected stateProvider: StateProvider,
    private configServiceProvider: () => ConfigService,
    private v2UpgradeTokenStateService: V2UpgradeTokenStateService,
    private managedSettingsService: ManagedSettingsService,
    private appIdService: AppIdService,
    private logService: LogService,
    private tokenServiceProvider: () => TokenService,
    private userAgent: string | null = null,
  ) {}

  init(): void {
    if (this.initialized) {
      return;
    }
    this.initialized = true;

    this.accountService.accounts$
      .pipe(
        mergeMap((accounts) => Object.keys(accounts) as UserId[]),
        distinct(),
      )
      .subscribe((userId) => this.followAccessToken(userId));
  }

  userClient$(userId: UserId): Observable<Rc<PasswordManagerClient>> {
    return defer(() => this.longLivedEnabled(userId)).pipe(
      switchMap((longLived) => {
        if (!longLived) {
          return this.legacyUserClient$(userId);
        }
        // Emits the client once created and completes when the user logs out. Unsubscribing
        // never disposes the client: it lives as long as the user is logged in.
        return this.waitForLoggedInUser$(userId).pipe(
          switchMap((user) => {
            const loggedOut$ = this.user$(userId).pipe(filter((current) => current !== user));
            return concat(
              defer(() => user.client()),
              NEVER,
            ).pipe(takeUntil(loggedOut$));
          }),
        );
      }),
    );
  }

  /**
   * On the long-lived path, an unlock writes the user key to state before the organization keys
   * reach the client, so consumers can wait for this before they decrypt. The short-lived client is
   * rebuilt from state whenever the keys change and is never missing keys that state has, so it is
   * always ready.
   */
  cryptoReady$(userId: UserId): Observable<boolean> {
    return defer(() => this.longLivedEnabled(userId)).pipe(
      switchMap((longLived) =>
        longLived
          ? this.user$(userId).pipe(switchMap((user) => user?.ready$ ?? of(false)))
          : of(true),
      ),
      distinctUntilChanged(),
    );
  }

  /**
   * Unlocks the user crypto of the user's long-lived client and returns that client. Organization
   * keys follow in {@link setOrgKeys}. A client that is already unlocked keeps the keys it holds,
   * and the unlock succeeds.
   *
   * The returned {@link Rc} is the one the service keeps for the life of the client, so taking a
   * reference and disposing it never frees the client.
   */
  async unlock(
    userId: UserId,
    request: SdkUnlockRequest,
  ): Promise<Rc<PasswordManagerClient> | null> {
    // `null` makes the caller unlock through a register client.
    if (!(await this.longLivedEnabled(userId))) {
      return null;
    }

    const user = await firstValueFrom(this.waitForLoggedInUser$(userId));
    await user.client();

    const [v2UpgradeToken, accounts, kdfConfig] = await Promise.all([
      firstValueFrom(this.v2UpgradeTokenStateService.v2UpgradeToken$(userId)),
      firstValueFrom(this.accountService.accounts$),
      firstValueFrom(this.kdfConfigServiceProvider().getKdfConfig$(userId)),
    ]);
    const email = accounts[userId]?.email;
    if (email == null) {
      const error = new Error(
        `Failed to unlock the SDK client for user (${userId}): the account has no email`,
      );
      this.logService.error(error.message);
      throw error;
    }
    if (kdfConfig == null) {
      const error = new Error(
        `Failed to unlock the SDK client for user (${userId}): the account has no KDF config`,
      );
      this.logService.error(error.message);
      throw error;
    }

    return await user.unlock({
      ...request,
      email,
      kdfParams: kdfConfig.toSdkConfig(),
      upgradeToken: v2UpgradeToken ?? undefined,
    });
  }

  /**
   * Clears the keys of the user's long-lived client. The client instance is kept, so a later
   * {@link unlock} unlocks the same instance.
   *
   * Never rejects: the lock service wipes the rest of the user's decrypted state after this
   * resolves, and a rejection would leave the vault unlocked.
   */
  async lock(userId: UserId): Promise<void> {
    const user = this.user(userId);
    // Without a client there is nothing to lock, and a client created later starts locked.
    if (user == null) {
      return;
    }
    await user.lock();
  }

  logout(userId: UserId): void {
    this.removeUser(userId);
  }

  /**
   * Loads the flags into the user's long-lived client. See {@link UserClient.setFlags} for how it
   * waits for a client that is being created.
   */
  async setFlags(userId: UserId, flags: Map<string, boolean>): Promise<void> {
    await (await this.userForPush(userId))?.setFlags(flags);
  }

  /**
   * The completion point of every unlock: once the keys are applied, the client is ready. See
   * {@link UserClient.setOrgKeys} for the states it applies in and how it fails closed.
   */
  async setOrgKeys(
    userId: UserId,
    orgKeys: Record<OrganizationId, UnsignedSharedKey>,
  ): Promise<void> {
    await (await this.userForPush(userId))?.setOrgKeys(orgKeys);
  }

  /**
   * Whether the user is on the long-lived client path. A failed flag lookup lands on the
   * short-lived path.
   */
  protected longLivedEnabled(userId: UserId): Promise<boolean> {
    let enabled = this.longLivedFlags.get(userId);
    if (enabled == null) {
      enabled = firstValueFrom(
        defer(() =>
          this.configServiceProvider().userCachedFeatureFlag$(
            FeatureFlag.PM31844_LongLivedSdkClient,
            userId,
          ),
        ),
      ).catch(() => false);
      this.longLivedFlags.set(userId, enabled);
    }
    return enabled;
  }

  /**
   * Follows the access token of one account for the life of the service. While the token exists
   * (logged in), a user on the long-lived path has a {@link UserClient}, and when it disappears
   * the object is disposed. The token also covers logouts that do not call {@link logout}.
   */
  private followAccessToken(userId: UserId): void {
    let loggedIn = false;
    this.loggedIn$(userId).subscribe({
      next: (hasToken) => {
        loggedIn = hasToken;
        if (!hasToken) {
          this.removeUser(userId);
          return;
        }
        void this.longLivedEnabled(userId).then((longLived) => {
          // The token can disappear while the flag is read.
          if (longLived && loggedIn) {
            this.addUser(userId);
          }
        });
      },
      error: (e: unknown) =>
        this.logService.error(`Failed to watch the access token of user (${userId})`, e),
    });
  }

  private addUser(userId: UserId): void {
    if (this.users$.value.has(userId)) {
      return;
    }
    const user = new UserClient(userId, () => this.createLockedClient(userId), this.logService);
    this.users$.next(new Map(this.users$.value).set(userId, user));
  }

  /**
   * The user's {@link UserClient} for a push, or `null` on the short-lived path, where pushes do
   * nothing. The object is read before the flag, so a push lands on the client that exists when
   * it is made.
   *
   * @throws {SdkClientUnavailableError} with reason `missing` if the user is on the long-lived
   * path and has no client
   */
  private async userForPush(userId: UserId): Promise<UserClient | null> {
    const user = this.user(userId);
    if (user != null) {
      return user;
    }
    if (!(await this.longLivedEnabled(userId))) {
      return null;
    }
    throw new SdkClientUnavailableError(userId, "missing");
  }

  /** Removes the user's object before disposing it, so its `userClient$` completes first. */
  private removeUser(userId: UserId): void {
    const user = this.user(userId);
    // Already removed, or never had a client: there is nothing to dispose.
    if (user == null) {
      return;
    }
    const users = new Map(this.users$.value);
    users.delete(userId);
    this.users$.next(users);
    user.dispose();
  }

  /**
   * Emits the user's {@link UserClient} and completes. The object is added shortly after the
   * access token appears, so a user with a token waits for it. Errors with
   * {@link UserNotLoggedInError} if the user has no token, or loses it first.
   */
  private waitForLoggedInUser$(userId: UserId): Observable<UserClient> {
    return combineLatest([this.loggedIn$(userId), this.user$(userId)]).pipe(
      takeWhile(([loggedIn]) => loggedIn),
      map(([, user]) => user),
      filter((user): user is UserClient => user != null),
      take(1),
      throwIfEmpty(() => new UserNotLoggedInError(userId)),
    );
  }

  /** The user's current {@link UserClient}, or `undefined` while the user has none. */
  private user(userId: UserId): UserClient | undefined {
    return this.users$.value.get(userId);
  }

  /** The user's current {@link UserClient}, or `undefined` while the user has none. */
  private user$(userId: UserId): Observable<UserClient | undefined> {
    return this.users$.pipe(
      map((users) => users.get(userId)),
      distinctUntilChanged(),
    );
  }

  private loggedIn$(userId: UserId): Observable<boolean> {
    return defer(() => this.tokenServiceProvider().hasAccessToken$(userId)).pipe(
      distinctUntilChanged(),
    );
  }

  private legacyUserClient$(userId: UserId): Observable<Rc<PasswordManagerClient>> {
    return this.internalClient$(userId).pipe(
      takeWhile((client) => client !== undefined, false),
      // Filter out clients that have been marked for disposal. This can happen in the
      // race window where `internalClient$`'s `combineLatest` re-emits (e.g. during
      // unlock when org keys / user key re-emit): the previous inner Observable's
      // cleanup marks the old Rc for disposal before the new client finishes its
      // async initialization, leaving the shared ReplaySubject holding a disposed
      // reference that would otherwise throw on `take()`.
      filter((client) => !client.isMarkedForDisposal),
      throwIfEmpty(() => new UserNotLoggedInError(userId)),
    );
  }

  /** Creates a client that can make authenticated requests but holds no keys. */
  private async createLockedClient(userId: UserId): Promise<PasswordManagerClient> {
    await SdkLoadService.Ready;
    const env = await firstValueFrom(this.environmentService.getEnvironment$(userId));
    const settings = await this.toSettings(env);
    const managedSettings = await firstValueFrom(this.managedSettingsService.client$);
    const client = await this.sdkClientFactory.createSdkClient(
      new JsTokenProvider(this.apiServiceProvider, userId),
      settings,
      managedSettings,
    );
    try {
      await this.initializeClient(userId, client);
    } catch (e) {
      client.free();
      throw e;
    }
    return client;
  }

  /**
   * Creates a client for a specific user by using the existing state of the application.
   * @param userId The user id for which to create the client
   * @returns An observable that emits the client for the user
   */
  private internalClient$(userId: UserId): Observable<Rc<PasswordManagerClient>> {
    const cached = this.sdkClientCache.get(userId);
    if (cached !== undefined) {
      return cached;
    }

    const account$ = this.accountService.accounts$.pipe(
      map((accounts) => accounts[userId]),
      distinctUntilChanged(),
    );
    const kdfParams$ = this.kdfConfigServiceProvider()
      .getKdfConfig$(userId)
      .pipe(distinctUntilChanged());
    const accountCryptographicState$ = this.accountCryptographyStateServiceProvider()
      .accountCryptographicState$(userId)
      .pipe(distinctUntilChanged());
    const keyService = this.keyServiceProvider();
    const userKey$ = keyService.userKey$(userId).pipe(distinctUntilChanged());
    const orgKeys$ = keyService.encryptedOrgKeys$(userId).pipe(
      distinctUntilChanged(compareValues), // The upstream observable emits different objects with the same values
    );
    const v2UpgradeToken$ = this.v2UpgradeTokenStateService
      .v2UpgradeToken$(userId)
      .pipe(distinctUntilChanged());

    const client$ = combineLatest([
      this.environmentService.getEnvironment$(userId),
      account$,
      kdfParams$,
      accountCryptographicState$,
      userKey$,
      orgKeys$,
      v2UpgradeToken$,
      SdkLoadService.Ready, // Makes sure we wait (once) for the SDK to be loaded
    ]).pipe(
      // switchMap is required to allow the clean-up logic to be executed when `combineLatest` emits a new value.
      switchMap(
        ([
          env,
          account,
          kdfParams,
          accountCryptographicState,
          userKey,
          orgKeys,
          v2UpgradeToken,
        ]) => {
          // Create our own observable to be able to implement clean-up logic
          return new Observable<Rc<PasswordManagerClient>>((subscriber) => {
            const createAndInitializeClient = async () => {
              if (env == null) {
                return undefined;
              }

              const settings = await this.toSettings(env);
              const managedSettings = await firstValueFrom(this.managedSettingsService.client$);

              const createMeasurement = this.logService.startMeasurement(
                LIFETIME_TRACK_GROUP,
                LIFETIME_TRACK,
                "create",
              );
              const client = await this.sdkClientFactory.createSdkClient(
                new JsTokenProvider(this.apiServiceProvider, userId),
                settings,
                managedSettings,
              );
              createMeasurement.finish();
              await this.initializeClient(userId, client);

              // Returns a locked SDK client, if any of these values are missing
              if (kdfParams == null || accountCryptographicState == null || userKey == null) {
                return client;
              }

              await this.initializeClientCrypto(
                userId,
                client,
                account,
                kdfParams.toSdkConfig(),
                accountCryptographicState,
                orgKeys,
                v2UpgradeToken,
              );

              return client;
            };

            let client: Rc<PasswordManagerClient> | undefined;
            createAndInitializeClient()
              .then((c) => {
                client = c === undefined ? undefined : new Rc(c);

                subscriber.next(client);
              })
              .catch((e) => {
                subscriber.error(e);
              });

            return () => {
              if (client == null) {
                return;
              }

              const disposeMeasurement = this.logService.startMeasurement(
                LIFETIME_TRACK_GROUP,
                LIFETIME_TRACK,
                "dispose",
              );
              client.markForDisposal();
              disposeMeasurement.finish();
            };
          });
        },
      ),
      tap({ finalize: () => this.sdkClientCache.delete(userId) }),
      share({
        connector: () => new ReplaySubject(1),
        resetOnRefCountZero: () => timer(1000),
      }),
    );

    this.sdkClientCache.set(userId, client$);
    return client$;
  }

  private async initializeClient(userId: UserId, client: PasswordManagerClient) {
    // Initialize the client managed repositories.
    await initializeClientManagedState(userId, client.platform().state(), this.stateProvider);
    client
      .km_state_bridge()
      .register_bridge_impl(new JsWasmStateBridge(this.stateProvider, userId));
    await this.loadFeatureFlags(client);
  }

  private async initializeClientCrypto(
    userId: UserId,
    client: PasswordManagerClient,
    account: AccountInfo,
    kdf: Kdf,
    accountCryptographicState: WrappedAccountCryptographicState,
    orgKeys: Record<OrganizationId, EncString>,
    v2UpgradeToken: V2UpgradeToken | null,
  ) {
    const userCryptoMeasurement = this.logService.startMeasurement(
      CRYPTO_TRACK_GROUP,
      CRYPTO_TRACK,
      "Decrypt User Keys",
    );
    await client.crypto().initialize_user_crypto({
      userId: asUuid(userId),
      email: account.email,
      method: { clientManagedState: {} },
      kdfParams: kdf,
      accountCryptographicState: accountCryptographicState,
      upgradeToken: v2UpgradeToken ?? undefined,
    });
    userCryptoMeasurement.finish();

    // We initialize the org crypto even if the org_keys are
    // null to make sure any existing org keys are cleared.
    const orgCryptoMeasurement = this.logService.startMeasurement(
      CRYPTO_TRACK_GROUP,
      CRYPTO_TRACK,
      "Decrypt Organization Keys",
    );
    await client.crypto().initialize_org_crypto({
      organizationKeys: new Map(
        Object.entries(orgKeys).map(([k, v]) => [asUuid(k), v.toJSON() as UnsignedSharedKey]),
      ),
    });
    orgCryptoMeasurement.finish([["Organizations", Object.keys(orgKeys).length]]);
  }

  private async loadFeatureFlags(client: PasswordManagerClient) {
    const serverConfig = await firstValueFrom(this.configServiceProvider().serverConfig$);
    await client.platform().load_flags(toSdkFeatureFlags(serverConfig));
  }

  private async toSettings(env: Environment): Promise<ClientSettings> {
    return {
      apiUrl: env.getApiUrl(),
      identityUrl: env.getIdentityUrl(),
      deviceType: toSdkDevice(this.platformUtilsService.getDevice()),
      deviceIdentifier: await this.appIdService.getAppId(),
      bitwardenClientVersion: await this.platformUtilsService.getApplicationVersionNumber(),
      userAgent: this.userAgent ?? navigator.userAgent,
    };
  }
}
