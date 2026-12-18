import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, firstValueFrom, of, Subject, throwError } from "rxjs";

// This import has been flagged as unallowed for this class. It may be involved in a circular dependency loop.
// eslint-disable-next-line no-restricted-imports
import { KdfConfigService, KeyService } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import { EncryptedString, PBKDF2KdfConfig, SymmetricCryptoKey } from "@bitwarden/legacy-crypto";
import { Measurement } from "@bitwarden/logging";
import {
  CryptoClient,
  PasswordManagerClient,
  UnlockClient,
  UnlockError,
  UnsignedSharedKey,
  WrappedAccountCryptographicState,
} from "@bitwarden/sdk-internal";

import {
  ObservableTracker,
  FakeAccountService,
  FakeStateProvider,
  mockAccountServiceWith,
  mockAccountInfoWith,
  mockManagedSettingsService,
} from "../../../../spec";
import { ApiService } from "../../../abstractions/api.service";
import { AccountInfo } from "../../../auth/abstractions/account.service";
import { TokenService } from "../../../auth/abstractions/token.service";
import { DefaultFeatureFlagValue, FeatureFlag } from "../../../enums/feature-flag.enum";
import { AccountCryptographicStateService } from "../../../key-management/account-cryptography/account-cryptographic-state.service";
import { V2UpgradeTokenStateService } from "../../../key-management/upgrade-token/abstractions/v2-upgrade-token-state.service.abstraction";
import { OrganizationId, UserId } from "../../../types/guid";
import { UserKey } from "../../../types/key";
import { AppIdService } from "../../abstractions/app-id.service";
import { ConfigService } from "../../abstractions/config/config.service";
import { ServerConfig } from "../../abstractions/config/server-config";
import { Environment, EnvironmentService } from "../../abstractions/environment.service";
import { LogService } from "../../abstractions/log.service";
import { PlatformUtilsService } from "../../abstractions/platform-utils.service";
import { SdkClientFactory } from "../../abstractions/sdk/sdk-client-factory";
import { SdkLoadService } from "../../abstractions/sdk/sdk-load.service";
import {
  asUuid,
  SdkClientUnavailableError,
  SdkUnlockRequest,
  UserNotLoggedInError,
} from "../../abstractions/sdk/sdk.service";
import { Rc } from "../../misc/reference-counting/rc";
import { Utils } from "../../misc/utils";
import { ServerConfigData } from "../../models/data/server-config.data";

import { DefaultSdkService } from "./default-sdk.service";

// The real guard needs the WASM module, so this mirrors it: the SDK's UnlockError is an Error
// named "UnlockError".
jest.mock("@bitwarden/sdk-internal", () => ({
  ...jest.requireActual("@bitwarden/sdk-internal"),
  isUnlockError: (e: unknown) => e instanceof Error && e.name === "UnlockError",
}));

class TestSdkLoadService extends SdkLoadService {
  protected override load(): Promise<void> {
    // Simulate successful WASM load
    return Promise.resolve();
  }
}

describe("DefaultSdkService", () => {
  const appId = "app-id";

  let sdkClientFactory!: MockProxy<SdkClientFactory>;
  let environmentService!: MockProxy<EnvironmentService>;
  let platformUtilsService!: MockProxy<PlatformUtilsService>;
  let kdfConfigService!: MockProxy<KdfConfigService>;
  let keyService!: MockProxy<KeyService>;
  let accountCryptographicStateService!: MockProxy<AccountCryptographicStateService>;
  let configService!: MockProxy<ConfigService>;
  let service!: DefaultSdkService;
  let accountService!: FakeAccountService;
  let fakeStateProvider!: FakeStateProvider;
  let apiService!: MockProxy<ApiService>;
  let upgradeTokenStateService!: MockProxy<V2UpgradeTokenStateService>;
  let appIdService!: MockProxy<AppIdService>;
  let logService!: MockProxy<LogService>;
  let tokenService!: MockProxy<TokenService>;

  beforeEach(async () => {
    await new TestSdkLoadService().loadAndInit();

    sdkClientFactory = mock<SdkClientFactory>();
    environmentService = mock<EnvironmentService>();
    platformUtilsService = mock<PlatformUtilsService>();
    kdfConfigService = mock<KdfConfigService>();
    keyService = mock<KeyService>();
    accountCryptographicStateService = mock<AccountCryptographicStateService>();
    apiService = mock<ApiService>();
    const mockUserId = Utils.newGuid() as UserId;
    accountService = mockAccountServiceWith(mockUserId);
    fakeStateProvider = new FakeStateProvider(accountService);
    configService = mock<ConfigService>();
    upgradeTokenStateService = mock<V2UpgradeTokenStateService>();
    appIdService = mock<AppIdService>();
    appIdService.getAppId.mockResolvedValue(appId);

    configService.serverConfig$ = new BehaviorSubject(null);
    configService.sdkFeatureFlags$ = new BehaviorSubject(new Map());
    configService.userCachedSdkFeatureFlags$.mockReturnValue(of(new Map()));
    logService = mock<LogService>({ startMeasurement: () => mock<Measurement>() });
    tokenService = mock<TokenService>();
    tokenService.hasAccessToken$.mockReturnValue(of(true));

    // Can't use `of(mock<Environment>())` for some reason
    environmentService.environment$ = new BehaviorSubject(mock<Environment>());
  });

  /**
   * The rollout flag is captured on first use, so stub it before creating the service. Calls
   * `init` like app startup does, unless told not to.
   */
  function createService({ init = true }: { init?: boolean } = {}): DefaultSdkService {
    const created = new DefaultSdkService(
      sdkClientFactory,
      environmentService,
      platformUtilsService,
      accountService,
      () => kdfConfigService,
      () => keyService,
      () => accountCryptographicStateService,
      () => apiService,
      fakeStateProvider,
      () => configService,
      upgradeTokenStateService,
      mockManagedSettingsService(),
      appIdService,
      logService,
      () => tokenService,
    );
    if (init) {
      created.init();
    }
    return created;
  }

  describe("client$ without BW user", () => {
    beforeEach(() => {
      sdkClientFactory.createSdkClient.mockResolvedValue(createMockClient());
      service = createService();
    });

    it("creates the SDK client with the app ID as the device identifier", async () => {
      await firstValueFrom(service.client$);

      const [, settings] = sdkClientFactory.createSdkClient.mock.calls[0];
      expect(settings?.deviceIdentifier).toBe(appId);
    });

    it("loads the SDK feature flags from the config service", async () => {
      const flags = new Map([["server-flag", true]]);
      configService.sdkFeatureFlags$ = new BehaviorSubject(flags);
      service = createService();

      const client = await firstValueFrom(service.client$);

      expect(client.platform().load_flags).toHaveBeenCalledWith(flags);
      expect(configService.userCachedSdkFeatureFlags$).not.toHaveBeenCalled();
    });
  });

  describe.each([
    ["the long-lived client flag is off", () => of(false)],
    ["the long-lived client flag lookup fails", () => throwError(() => new Error("lookup failed"))],
  ])("given %s", (_, flag$) => {
    beforeEach(() => {
      configService.userCachedFeatureFlag$.mockImplementation(flag$ as any);
      service = createService();
    });

    it("creates no clients for the logged-in accounts", async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(sdkClientFactory.createSdkClient).not.toHaveBeenCalled();
    });

    describe("userClient$", () => {
      describe("given the user is logged in", () => {
        const userId = "0da62ebd-98bb-4f42-a846-64e8555087d7" as UserId;
        beforeEach(() => {
          environmentService.getEnvironment$
            .calledWith(userId)
            .mockReturnValue(new BehaviorSubject(mock<Environment>()));
          accountService.accounts$ = of({
            [userId]: mockAccountInfoWith({
              email: "email",
              name: "name",
            }),
          });
          kdfConfigService.getKdfConfig$
            .calledWith(userId)
            .mockReturnValue(of(PBKDF2KdfConfig.createDefault()));
          keyService.userKey$
            .calledWith(userId)
            .mockReturnValue(of(new SymmetricCryptoKey(new Uint8Array(64)) as UserKey));
          keyService.encryptedOrgKeys$.calledWith(userId).mockReturnValue(of({}));
          accountCryptographicStateService.accountCryptographicState$
            .calledWith(userId)
            .mockReturnValue(
              of({
                V1: {
                  private_key: "private-key" as EncryptedString,
                },
              }),
            );
          upgradeTokenStateService.v2UpgradeToken$.calledWith(userId).mockReturnValue(of(null));
          service = createService();
        });

        describe("given the SDK client factory creates a client", () => {
          let mockClient!: MockProxy<PasswordManagerClient>;

          beforeEach(() => {
            mockClient = createMockClient();
            sdkClientFactory.createSdkClient.mockResolvedValue(mockClient);
          });

          it("creates an internal SDK client when called the first time", async () => {
            await firstValueFrom(service.userClient$(userId));

            expect(sdkClientFactory.createSdkClient).toHaveBeenCalled();
          });

          it("creates the SDK client with the app ID as the device identifier", async () => {
            await firstValueFrom(service.userClient$(userId));

            const [, settings] = sdkClientFactory.createSdkClient.mock.calls[0];
            expect(settings?.deviceIdentifier).toBe(appId);
          });

          it("loads the SDK feature flags from the config service into the client", async () => {
            const flags = new Map([["force-upgrade-v2-encryption", true]]);
            configService.sdkFeatureFlags$ = new BehaviorSubject(flags);

            await firstValueFrom(service.userClient$(userId));

            expect(mockClient.platform().load_flags).toHaveBeenCalledWith(flags);
            expect(configService.userCachedSdkFeatureFlags$).not.toHaveBeenCalled();
          });

          it("provides the user's access token from the API service to the SDK client", async () => {
            apiService.getActiveBearerToken.calledWith(userId).mockResolvedValue("access-token");
            await firstValueFrom(service.userClient$(userId));

            const [tokenProvider] = sdkClientFactory.createSdkClient.mock.calls[0];
            await expect(tokenProvider.get_access_token()).resolves.toBe("access-token");
            expect(apiService.getActiveBearerToken).toHaveBeenCalledWith(userId);
          });

          it("does not create an SDK client when called the second time with same userId", async () => {
            const subject_1 = new BehaviorSubject<Rc<PasswordManagerClient> | undefined>(undefined);
            const subject_2 = new BehaviorSubject<Rc<PasswordManagerClient> | undefined>(undefined);

            // Use subjects to ensure the subscription is kept alive
            service.userClient$(userId).subscribe(subject_1);
            service.userClient$(userId).subscribe(subject_2);

            // Let the async client initialization in internalClient$ settle.
            await new Promise((resolve) => setTimeout(resolve, 0));

            expect(subject_1.value.take().value).toBe(mockClient);
            expect(subject_2.value.take().value).toBe(mockClient);
            expect(sdkClientFactory.createSdkClient).toHaveBeenCalledTimes(1);
          });

          it("destroys the internal SDK client when all subscriptions are closed", async () => {
            jest.useFakeTimers();
            const subject_1 = new BehaviorSubject<Rc<PasswordManagerClient> | undefined>(undefined);
            const subject_2 = new BehaviorSubject<Rc<PasswordManagerClient> | undefined>(undefined);
            const subscription_1 = service.userClient$(userId).subscribe(subject_1);
            const subscription_2 = service.userClient$(userId).subscribe(subject_2);
            await jest.advanceTimersByTimeAsync(0);

            subscription_1.unsubscribe();
            subscription_2.unsubscribe();

            await jest.advanceTimersByTimeAsync(0);
            expect(mockClient.free).not.toHaveBeenCalled();

            await jest.advanceTimersByTimeAsync(1000);
            expect(mockClient.free).toHaveBeenCalledTimes(1);
            jest.useRealTimers();
          });

          it("does not destroy the internal SDK client if resubscribed within 1 second", async () => {
            jest.useFakeTimers();
            const subject_1 = new BehaviorSubject<Rc<PasswordManagerClient> | undefined>(undefined);
            const subscription_1 = service.userClient$(userId).subscribe(subject_1);
            await jest.advanceTimersByTimeAsync(0);

            subscription_1.unsubscribe();
            await jest.advanceTimersByTimeAsync(500);
            expect(mockClient.free).not.toHaveBeenCalled();

            // Resubscribe before the 1 second delay
            const subject_2 = new BehaviorSubject<Rc<PasswordManagerClient> | undefined>(undefined);
            const subscription_2 = service.userClient$(userId).subscribe(subject_2);
            await jest.advanceTimersByTimeAsync(1000);

            // Client should not be freed since we resubscribed
            expect(mockClient.free).not.toHaveBeenCalled();
            expect(sdkClientFactory.createSdkClient).toHaveBeenCalledTimes(1);
            subscription_2.unsubscribe();
            jest.useRealTimers();
          });

          it("emits a new locked client and frees the previous unlocked client when the userKey is unset", async () => {
            const userKey$ = new BehaviorSubject(
              new SymmetricCryptoKey(new Uint8Array(64)) as UserKey,
            );
            keyService.userKey$.calledWith(userId).mockReturnValue(userKey$);

            const userClientTracker = new ObservableTracker(service.userClient$(userId), false);
            await userClientTracker.pauseUntilReceived(1, 200);

            userKey$.next(undefined);
            await userClientTracker.pauseUntilReceived(2);

            expect(mockClient.free).toHaveBeenCalledTimes(1);
            expect(sdkClientFactory.createSdkClient).toHaveBeenCalledTimes(2);
            expect(userClientTracker.emissions[1]).toBeDefined();
          });

          it("completes the subscription and frees the internal SDK client when the environment is unset (logout)", async () => {
            const env$ = new BehaviorSubject<Environment | undefined>(mock<Environment>());
            environmentService.getEnvironment$
              .calledWith(userId)
              .mockReturnValue(env$ as BehaviorSubject<Environment>);

            const userClientTracker = new ObservableTracker(service.userClient$(userId), false);
            await userClientTracker.pauseUntilReceived(1);

            env$.next(undefined);
            await userClientTracker.expectCompletion();

            expect(mockClient.free).toHaveBeenCalledTimes(1);
          });
        });
      });
    });

    describe("push methods", () => {
      const userId = "0da62ebd-98bb-4f42-a846-64e8555087d7" as UserId;

      it("resolves unlock with null without creating a client", async () => {
        await expect(
          service.unlock(userId, {
            userId: asUuid(userId),
            method: { clientManagedState: {} },
            accountCryptographicState: mock<WrappedAccountCryptographicState>(),
          }),
        ).resolves.toBeNull();
        expect(sdkClientFactory.createSdkClient).not.toHaveBeenCalled();
      });

      it("resolves lock, setFlags and setOrgKeys without creating a client", async () => {
        await expect(service.lock(userId)).resolves.toBeUndefined();
        await expect(service.setFlags(userId, new Map([["flag", true]]))).resolves.toBeUndefined();
        await expect(service.setOrgKeys(userId, {})).resolves.toBeUndefined();
        expect(sdkClientFactory.createSdkClient).not.toHaveBeenCalled();
      });

      it("resolves logout without creating a client", async () => {
        await expect(service.logout(userId)).resolves.toBeUndefined();
        expect(sdkClientFactory.createSdkClient).not.toHaveBeenCalled();
      });
    });

    describe("cryptoReady$", () => {
      const userId = "0da62ebd-98bb-4f42-a846-64e8555087d7" as UserId;

      it("emits true without creating a client", async () => {
        await expect(firstValueFrom(service.cryptoReady$(userId))).resolves.toBe(true);
        expect(sdkClientFactory.createSdkClient).not.toHaveBeenCalled();
      });

      it("stays true across lock and logout", async () => {
        await service.lock(userId);
        await expect(firstValueFrom(service.cryptoReady$(userId))).resolves.toBe(true);

        await service.logout(userId);
        await expect(firstValueFrom(service.cryptoReady$(userId))).resolves.toBe(true);
      });
    });
  });

  describe("given the long-lived client flag is on", () => {
    const userId = "0da62ebd-98bb-4f42-a846-64e8555087d7" as UserId;
    const userKey = new SymmetricCryptoKey(new Uint8Array(64)) as UserKey;
    const unlockRequest: SdkUnlockRequest = {
      userId: asUuid(userId),
      method: { clientManagedState: {} },
      accountCryptographicState: mock<WrappedAccountCryptographicState>(),
    };

    let accounts$!: BehaviorSubject<Record<UserId, AccountInfo>>;
    let hasAccessToken$!: BehaviorSubject<boolean>;
    let mockClient!: MockProxy<PasswordManagerClient>;
    let crypto!: MockProxy<CryptoClient>;
    let unlockClient!: MockProxy<UnlockClient>;

    beforeEach(() => {
      configService.userCachedFeatureFlag$.mockReturnValue(of(true) as any);
      accounts$ = new BehaviorSubject<Record<UserId, AccountInfo>>({
        [userId]: mockAccountInfoWith({ email: "email", name: "name" }),
      });
      accountService.accounts$ = accounts$;
      hasAccessToken$ = new BehaviorSubject(true);
      tokenService.hasAccessToken$.mockReturnValue(hasAccessToken$);
      environmentService.getEnvironment$
        .calledWith(userId)
        .mockReturnValue(new BehaviorSubject(mock<Environment>()));
      kdfConfigService.getKdfConfig$
        .calledWith(userId)
        .mockReturnValue(of(PBKDF2KdfConfig.createDefault()));
      upgradeTokenStateService.v2UpgradeToken$.calledWith(userId).mockReturnValue(of(null));

      mockClient = createMockClient();
      crypto = mock<CryptoClient>();
      crypto.get_user_encryption_key.mockResolvedValue(userKey.toBase64());
      mockClient.crypto.mockReturnValue(crypto);
      // Behaves like the SDK: unlocking a client that holds a user key fails with
      // `AlreadyUnlocked` and leaves the key alone, and locking clears the key.
      let clientHoldsUserKey = false;
      unlockClient = mock<UnlockClient>();
      unlockClient.unlock.mockImplementation(async () => {
        if (clientHoldsUserKey) {
          throw unlockError("AlreadyUnlocked");
        }
        clientHoldsUserKey = true;
      });
      unlockClient.lock.mockImplementation(async () => {
        clientHoldsUserKey = false;
      });
      mockClient.unlock.mockReturnValue(unlockClient);
      sdkClientFactory.createSdkClient.mockResolvedValue(mockClient);
    });

    /** Lets the accounts subscription and the client creation settle. */
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

    async function startUnlocked(): Promise<void> {
      service = createService();
      await settle();
      await service.unlock(userId, unlockRequest);
      await service.setOrgKeys(userId, {});
    }

    it("defaults the flag to off", () => {
      expect(DefaultFeatureFlagValue[FeatureFlag.PM31844_LongLivedSdkClient]).toBe(false);
    });

    describe("init", () => {
      it("creates no clients and watches no tokens until it is called", async () => {
        service = createService({ init: false });
        await settle();

        expect(tokenService.hasAccessToken$).not.toHaveBeenCalled();
        expect(sdkClientFactory.createSdkClient).not.toHaveBeenCalled();

        service.init();
        await settle();

        expect(tokenService.hasAccessToken$).toHaveBeenCalledWith(userId);
        expect(sdkClientFactory.createSdkClient).toHaveBeenCalledTimes(1);
      });

      it("lets an unlock that started before it finish once it is called", async () => {
        service = createService({ init: false });

        const unlock = service.unlock(userId, unlockRequest);
        await settle();
        expect(unlockClient.unlock).not.toHaveBeenCalled();
        service.init();

        await expect(unlock).resolves.toBe(await firstValueFrom(service.userClient$(userId)));
      });
    });

    describe("userClient$", () => {
      it("creates a locked client for a logged-in account without unlocking it", async () => {
        service = createService();

        const rc = await firstValueFrom(service.userClient$(userId));

        using ref = rc.take();
        expect(ref.value).toBe(mockClient);
        expect(sdkClientFactory.createSdkClient).toHaveBeenCalledTimes(1);
        expect(unlockClient.unlock).not.toHaveBeenCalled();
      });

      it("registers the state bridge on the locked client", async () => {
        service = createService();
        await settle();

        expect(mockClient.km_state_bridge().register_bridge_impl).toHaveBeenCalledTimes(1);
      });

      it("provides the user's access token from the API service to the SDK client", async () => {
        apiService.getActiveBearerToken.calledWith(userId).mockResolvedValue("access-token");
        service = createService();
        await settle();

        const [tokenProvider] = sdkClientFactory.createSdkClient.mock.calls[0];
        await expect(tokenProvider.get_access_token()).resolves.toBe("access-token");
      });

      it("creates one client for many operations and keeps it when every subscription drops", async () => {
        jest.useFakeTimers();
        try {
          service = createService();
          await jest.advanceTimersByTimeAsync(0);
          await service.unlock(userId, unlockRequest);
          await service.setOrgKeys(userId, {});

          for (let i = 0; i < 5; i++) {
            const subscription = service.userClient$(userId).subscribe();
            subscription.unsubscribe();
            await firstValueFrom(service.userClient$(userId));
          }
          await jest.advanceTimersByTimeAsync(5000);

          expect(sdkClientFactory.createSdkClient).toHaveBeenCalledTimes(1);
          expect(mockClient.free).not.toHaveBeenCalled();
        } finally {
          jest.useRealTimers();
        }
      });

      it("creates one client for concurrent operations on the same user", async () => {
        service = createService();

        await Promise.all([
          service.unlock(userId, unlockRequest),
          firstValueFrom(service.userClient$(userId)),
        ]);

        expect(sdkClientFactory.createSdkClient).toHaveBeenCalledTimes(1);
      });

      it("waits without emitting or erroring while the client is being created", async () => {
        let resolveClient!: (client: PasswordManagerClient) => void;
        sdkClientFactory.createSdkClient.mockReturnValue(
          new Promise((resolve) => (resolveClient = resolve)),
        );
        service = createService();

        const tracker = new ObservableTracker(service.userClient$(userId), false);
        const error = jest.fn();
        service.userClient$(userId).subscribe({ error });
        await settle();

        expect(tracker.emissions).toHaveLength(0);
        expect(error).not.toHaveBeenCalled();

        resolveClient(mockClient);
        await tracker.pauseUntilReceived(1);
        expect(error).not.toHaveBeenCalled();
      });

      it("errors with UserNotLoggedInError when the user is not logged in", async () => {
        hasAccessToken$.next(false);
        service = createService();

        await expect(firstValueFrom(service.userClient$(userId))).rejects.toThrow(
          UserNotLoggedInError,
        );
        expect(sdkClientFactory.createSdkClient).not.toHaveBeenCalled();
      });

      it("completes and disposes the client when the user logs out", async () => {
        service = createService();
        const tracker = new ObservableTracker(service.userClient$(userId), false);
        await tracker.pauseUntilReceived(1);

        await service.logout(userId);
        await logOut();

        await tracker.expectCompletion();
        expect(mockClient.free).toHaveBeenCalledTimes(1);
      });

      it("completes and disposes the client when the token is removed without a logout push", async () => {
        await startUnlocked();
        const tracker = new ObservableTracker(service.userClient$(userId), false);
        await tracker.pauseUntilReceived(1);

        await logOut();

        await tracker.expectCompletion();
        expect(mockClient.free).toHaveBeenCalledTimes(1);
        await expect(firstValueFrom(service.cryptoReady$(userId))).resolves.toBe(false);
      });

      it("emits the locked client to logout cleanup after logout, and disposes it when the token is removed", async () => {
        await startUnlocked();

        await service.logout(userId);
        // Logout cleanup subscribes after the logout, while the access token still exists.
        const tracker = new ObservableTracker(service.userClient$(userId), false);
        const [rc] = await tracker.pauseUntilReceived(1);

        {
          using ref = rc.take();
          expect(ref.value).toBe(mockClient);
        }
        expect(unlockClient.lock).toHaveBeenCalledTimes(1);
        await expect(firstValueFrom(service.cryptoReady$(userId))).resolves.toBe(false);
        expect(mockClient.free).not.toHaveBeenCalled();

        await logOut();

        await tracker.expectCompletion();
        expect(mockClient.free).toHaveBeenCalledTimes(1);
      });

      it("creates a fresh client when the user logs in again after a logout", async () => {
        service = createService();
        await settle();
        await service.logout(userId);
        await logOut();
        const secondClient = createMockClient();
        sdkClientFactory.createSdkClient.mockResolvedValue(secondClient);

        hasAccessToken$.next(true);
        await settle();

        const rc = await firstValueFrom(service.userClient$(userId));
        using ref = rc.take();
        expect(ref.value).toBe(secondClient);
        expect(mockClient.free).toHaveBeenCalledTimes(1);
      });

      it("frees a client that finishes creating after its token was removed, and never emits it", async () => {
        let resolveClient!: (client: PasswordManagerClient) => void;
        sdkClientFactory.createSdkClient.mockReturnValue(
          new Promise((resolve) => (resolveClient = resolve)),
        );
        service = createService();
        const next = jest.fn();
        service.userClient$(userId).subscribe({ next, error: () => {} });
        await settle();

        hasAccessToken$.next(false);
        await settle();
        resolveClient(mockClient);
        await settle();

        expect(mockClient.free).toHaveBeenCalledTimes(1);
        expect(next).not.toHaveBeenCalled();
      });

      it("frees a client that finishes creating after its user logged out, and never emits it", async () => {
        let resolveClient!: (client: PasswordManagerClient) => void;
        sdkClientFactory.createSdkClient.mockReturnValue(
          new Promise((resolve) => (resolveClient = resolve)),
        );
        service = createService();
        const next = jest.fn();
        service.userClient$(userId).subscribe({ next, error: () => {} });
        await settle();

        await service.logout(userId);
        await logOut();
        resolveClient(mockClient);
        await settle();

        expect(mockClient.free).toHaveBeenCalledTimes(1);
        expect(next).not.toHaveBeenCalled();
      });

      it("emits only the client of the latest login when an earlier creation finishes late", async () => {
        let resolveStale!: (client: PasswordManagerClient) => void;
        sdkClientFactory.createSdkClient.mockReturnValueOnce(
          new Promise((resolve) => (resolveStale = resolve)),
        );
        service = createService();
        await settle();
        await logOut();
        const freshClient = createMockClient();
        sdkClientFactory.createSdkClient.mockResolvedValue(freshClient);
        hasAccessToken$.next(true);
        await settle();

        resolveStale(mockClient);
        await settle();

        expect(mockClient.free).toHaveBeenCalledTimes(1);
        const rc = await firstValueFrom(service.userClient$(userId));
        using ref = rc.take();
        expect(ref.value).toBe(freshClient);
      });
    });

    describe("unlock", () => {
      it("returns the long-lived client it unlocked", async () => {
        service = createService();

        const rc = await service.unlock(userId, unlockRequest);

        expect(rc).toBe(await firstValueFrom(service.userClient$(userId)));
      });

      it("keeps the long-lived client when a reference taken from the returned client is disposed", async () => {
        service = createService();

        const rc = await service.unlock(userId, unlockRequest);
        {
          using ref = rc!.take();
          expect(ref.value).toBe(mockClient);
        }

        expect(mockClient.free).not.toHaveBeenCalled();
        expect(rc!.isMarkedForDisposal).toBe(false);
      });

      it("unlocks the client with the request and the user's state", async () => {
        service = createService();

        await service.unlock(userId, unlockRequest);

        expect(unlockClient.unlock).toHaveBeenCalledWith({
          legacy: {
            ...unlockRequest,
            email: "email",
            kdfParams: PBKDF2KdfConfig.createDefault().toSdkConfig(),
            upgradeToken: undefined,
          },
        });
      });

      it("never locks the client before unlocking it, so the user key in state is left alone", async () => {
        service = createService();

        await service.unlock(userId, unlockRequest);

        expect(unlockClient.lock).not.toHaveBeenCalled();
        expect(unlockClient.unlock).toHaveBeenCalledTimes(1);
      });

      it("checks the request again on a client that is already unlocked", async () => {
        await startUnlocked();
        unlockClient.lock.mockClear();
        const tracker = new ObservableTracker(service.cryptoReady$(userId));

        const rc = await service.unlock(userId, unlockRequest);

        expect(rc).toBe(await firstValueFrom(service.userClient$(userId)));
        expect(unlockClient.lock).toHaveBeenCalledTimes(1);
        expect(tracker.emissions).toEqual([true, false]);
      });

      it("rejects a wrong request on a client that is already unlocked, and leaves it locked", async () => {
        await startUnlocked();
        const error = unlockError("EncryptionSettings");
        unlockClient.unlock
          .mockRejectedValueOnce(unlockError("AlreadyUnlocked"))
          .mockRejectedValueOnce(error);

        await expect(service.unlock(userId, unlockRequest)).rejects.toBe(error);

        expect(await firstValueFrom(service.cryptoReady$(userId))).toBe(false);
      });

      it("rejects with any other unlock error", async () => {
        service = createService();
        const error = unlockError("EncryptionSettings");
        unlockClient.unlock.mockRejectedValueOnce(error);

        await expect(service.unlock(userId, unlockRequest)).rejects.toBe(error);
      });

      it("unlocks a client whose earlier unlock failed", async () => {
        service = createService();
        unlockClient.unlock.mockRejectedValueOnce(new Error("wrong password"));
        await expect(service.unlock(userId, unlockRequest)).rejects.toThrow("wrong password");

        await expect(service.unlock(userId, unlockRequest)).resolves.not.toBeNull();

        expect(unlockClient.lock).not.toHaveBeenCalled();
      });

      it("waits for the client being created, then unlocks it", async () => {
        let resolveClient!: (client: PasswordManagerClient) => void;
        sdkClientFactory.createSdkClient.mockReturnValue(
          new Promise((resolve) => (resolveClient = resolve)),
        );
        service = createService();
        await settle();

        const unlock = service.unlock(userId, unlockRequest);
        await settle();
        expect(unlockClient.unlock).not.toHaveBeenCalled();
        resolveClient(mockClient);

        await expect(unlock).resolves.toBe(await firstValueFrom(service.userClient$(userId)));
        expect(unlockClient.unlock).toHaveBeenCalledTimes(1);
      });

      it("rejects with UserNotLoggedInError when the user is not logged in", async () => {
        hasAccessToken$.next(false);
        service = createService();

        await expect(service.unlock(userId, unlockRequest)).rejects.toThrow(UserNotLoggedInError);
        expect(sdkClientFactory.createSdkClient).not.toHaveBeenCalled();
      });

      it("rejects with UserNotLoggedInError when the token is removed while the client is created", async () => {
        sdkClientFactory.createSdkClient.mockReturnValue(new Promise(() => {}));
        service = createService();
        await settle();

        const unlock = expect(service.unlock(userId, unlockRequest)).rejects.toThrow(
          UserNotLoggedInError,
        );
        await logOut();

        await unlock;
      });

      it("creates the client again when the user logs in after a failed creation", async () => {
        const creationError = new Error("creation failed");
        sdkClientFactory.createSdkClient.mockRejectedValueOnce(creationError);
        service = createService();
        await expect(service.unlock(userId, unlockRequest)).rejects.toMatchObject({
          cause: creationError,
        });

        await logOut();
        hasAccessToken$.next(true);

        await expect(service.unlock(userId, unlockRequest)).resolves.not.toBeNull();
        expect(sdkClientFactory.createSdkClient).toHaveBeenCalledTimes(2);
      });

      it("rejects with an error that names the creation and keeps its cause when the client cannot be created", async () => {
        const creationError = new Error("creation failed");
        sdkClientFactory.createSdkClient.mockRejectedValue(creationError);
        service = createService();

        await expect(service.unlock(userId, unlockRequest)).rejects.toMatchObject({
          message: `Failed to create the SDK client for user (${userId})`,
          cause: creationError,
        });
        expect(logService.error).toHaveBeenCalledWith(
          `Failed to create the SDK client for user (${userId})`,
          creationError,
        );
      });

      it.each([
        ["email", () => accounts$.next({})],
        [
          "KDF config",
          () => kdfConfigService.getKdfConfig$.calledWith(userId).mockReturnValue(of(null)),
        ],
      ])(
        "rejects and logs which value is missing when the account has no %s",
        async (missing, unset) => {
          service = createService();
          await settle();
          unset();
          const message = `Failed to unlock the SDK client for user (${userId}): the account has no ${missing}`;

          await expect(service.unlock(userId, unlockRequest)).rejects.toThrow(message);

          expect(logService.error).toHaveBeenCalledWith(message);
          expect(unlockClient.unlock).not.toHaveBeenCalled();
        },
      );

      it("frees a client whose initialization fails, and rejects", async () => {
        const initError = new Error("init failed");
        jest.mocked(mockClient.km_state_bridge().register_bridge_impl).mockImplementation(() => {
          throw initError;
        });
        service = createService();

        await expect(service.unlock(userId, unlockRequest)).rejects.toMatchObject({
          cause: initError,
        });
        expect(mockClient.free).toHaveBeenCalled();
      });
    });

    describe("lock", () => {
      it("clears the keys of the same client instance, which unlocks again", async () => {
        await startUnlocked();
        const before = await firstValueFrom(service.userClient$(userId));
        unlockClient.lock.mockClear();
        unlockClient.unlock.mockClear();

        await service.lock(userId);

        expect(unlockClient.lock).toHaveBeenCalledTimes(1);
        await expect(firstValueFrom(service.userClient$(userId))).resolves.toBe(before);

        await expect(service.unlock(userId, unlockRequest)).resolves.toBe(before);
        expect(unlockClient.unlock).toHaveBeenCalledTimes(1);
        await expect(firstValueFrom(service.cryptoReady$(userId))).resolves.toBe(false);
        expect(sdkClientFactory.createSdkClient).toHaveBeenCalledTimes(1);
        expect(mockClient.free).not.toHaveBeenCalled();
      });

      it("resolves without a client", async () => {
        service = createService({ init: false });

        await expect(service.lock(userId)).resolves.toBeUndefined();
        expect(sdkClientFactory.createSdkClient).not.toHaveBeenCalled();
      });

      it("resolves after logout", async () => {
        await startUnlocked();
        await service.logout(userId);
        await logOut();

        await expect(service.lock(userId)).resolves.toBeUndefined();
      });

      it("resolves and logs when clearing the keys fails", async () => {
        await startUnlocked();
        unlockClient.lock.mockRejectedValue(new Error("clear failed"));

        await expect(service.lock(userId)).resolves.toBeUndefined();

        expect(logService.error).toHaveBeenCalled();
        await expect(firstValueFrom(service.cryptoReady$(userId))).resolves.toBe(false);
      });
    });

    describe("flags at creation", () => {
      it("loads the flags of the user's stored config, not the active user's flags", async () => {
        expect(await firstValueFrom(accountService.activeAccount$)).not.toMatchObject({
          id: userId,
        });
        configService.sdkFeatureFlags$ = new BehaviorSubject(new Map([["server-flag", true]]));
        configService.userCachedSdkFeatureFlags$.mockImplementation((id) =>
          of(id === userId ? new Map([["stored-flag", true]]) : new Map()),
        );

        service = createService();
        await firstValueFrom(service.userClient$(userId));

        expect(mockClient.platform().load_flags).toHaveBeenCalledTimes(1);
        expect(mockClient.platform().load_flags).toHaveBeenCalledWith(
          new Map([["stored-flag", true]]),
        );
      });

      it("completes while a config refresh waits on setFlags", async () => {
        // A refresh pushes its flags before it stores the config and emits on serverConfig$ and
        // sdkFeatureFlags$.
        const refreshedConfig$ = new Subject<ServerConfig | null>();
        const refreshedFlags$ = new Subject<Map<string, boolean>>();
        configService.serverConfig$ = refreshedConfig$;
        configService.sdkFeatureFlags$ = refreshedFlags$;
        configService.userCachedSdkFeatureFlags$.mockImplementation((id) =>
          of(id === userId ? new Map([["stored-flag", false]]) : new Map()),
        );
        let finishCreation!: (client: PasswordManagerClient) => void;
        sdkClientFactory.createSdkClient.mockReturnValue(
          new Promise((resolve) => (finishCreation = resolve)),
        );
        service = createService();
        await settle();
        const pushedFlags = new Map([["stored-flag", true]]);

        const refresh = service.setFlags(userId, pushedFlags).then(() => {
          refreshedConfig$.next(configWithFlags({ "stored-flag": true }));
          refreshedFlags$.next(pushedFlags);
        });
        finishCreation(mockClient);
        await refresh;

        await expect(firstValueFrom(service.userClient$(userId))).resolves.toBeDefined();
        expect(jest.mocked(mockClient.platform().load_flags).mock.calls).toEqual([
          [new Map([["stored-flag", false]])],
          [pushedFlags],
        ]);
      });
    });

    describe("setFlags", () => {
      it("loads the flags into the long-lived client", async () => {
        service = createService();
        await settle();
        const flags = new Map([["flag", true]]);

        await service.setFlags(userId, flags);

        expect(mockClient.platform().load_flags).toHaveBeenCalledWith(flags);
      });

      it("waits for a client that is being created, then loads the flags", async () => {
        let finishCreation!: (client: PasswordManagerClient) => void;
        sdkClientFactory.createSdkClient.mockReturnValue(
          new Promise((resolve) => (finishCreation = resolve)),
        );
        service = createService();
        await settle();
        const flags = new Map([["flag", true]]);

        const setFlags = service.setFlags(userId, flags);
        await settle();
        expect(mockClient.platform().load_flags).not.toHaveBeenCalledWith(flags);
        finishCreation(mockClient);
        await setFlags;

        expect(mockClient.platform().load_flags).toHaveBeenLastCalledWith(flags);
      });

      it("rejects as missing without a client", async () => {
        service = createService({ init: false });

        await expect(service.setFlags(userId, new Map())).rejects.toMatchObject(
          unavailable("missing"),
        );
        expect(sdkClientFactory.createSdkClient).not.toHaveBeenCalled();
      });

      it("rejects as missing after logout", async () => {
        await startUnlocked();
        await service.logout(userId);
        await logOut();
        jest.mocked(mockClient.platform().load_flags).mockClear();

        await expect(service.setFlags(userId, new Map())).rejects.toMatchObject(
          unavailable("missing"),
        );
        expect(mockClient.platform().load_flags).not.toHaveBeenCalled();
      });
    });

    describe("setOrgKeys", () => {
      it("rejects as missing without a client", async () => {
        service = createService({ init: false });

        await expect(service.setOrgKeys(userId, {})).rejects.toMatchObject(unavailable("missing"));
        expect(sdkClientFactory.createSdkClient).not.toHaveBeenCalled();
      });

      it("rejects as locked while the client is being created", async () => {
        sdkClientFactory.createSdkClient.mockReturnValue(new Promise(() => {}));
        service = createService();
        await settle();

        await expect(service.setOrgKeys(userId, {})).rejects.toMatchObject(unavailable("locked"));
        expect(crypto.initialize_org_crypto).not.toHaveBeenCalled();
      });

      it("rejects as missing after logout", async () => {
        await startUnlocked();
        await service.logout(userId);
        await logOut();
        crypto.initialize_org_crypto.mockClear();

        await expect(service.setOrgKeys(userId, {})).rejects.toMatchObject(unavailable("missing"));
        expect(crypto.initialize_org_crypto).not.toHaveBeenCalled();
      });
    });

    describe("cryptoReady$", () => {
      it("is false for a locked client", async () => {
        service = createService();
        await settle();

        await expect(firstValueFrom(service.cryptoReady$(userId))).resolves.toBe(false);
      });

      it("stays false after unlock until the organization keys are applied", async () => {
        service = createService();
        await service.unlock(userId, unlockRequest);

        await expect(firstValueFrom(service.cryptoReady$(userId))).resolves.toBe(false);
      });

      it.each([
        ["no organization keys", {}],
        [
          "organization keys",
          { [Utils.newGuid() as OrganizationId]: "2.org-key" as UnsignedSharedKey },
        ],
      ])("becomes true once %s are applied", async (_, orgKeys) => {
        service = createService();
        await service.unlock(userId, unlockRequest);

        await service.setOrgKeys(userId, orgKeys);

        await expect(firstValueFrom(service.cryptoReady$(userId))).resolves.toBe(true);
        const [orgId, key] = Object.entries(orgKeys)[0] ?? [];
        expect(crypto.initialize_org_crypto).toHaveBeenCalledWith({
          organizationKeys: new Map(orgId == null ? [] : [[orgId, key]]),
        });
      });

      it("never emits false when organization keys are applied to a ready client", async () => {
        await startUnlocked();
        const tracker = new ObservableTracker(service.cryptoReady$(userId));

        await service.setOrgKeys(userId, {
          [Utils.newGuid() as OrganizationId]: "2.org-key" as UnsignedSharedKey,
        });
        await service.setOrgKeys(userId, {});

        expect(tracker.emissions).toEqual([true]);
      });

      it("keeps its value when unlock fails before reaching the client", async () => {
        await startUnlocked();
        kdfConfigService.getKdfConfig$.calledWith(userId).mockReturnValue(of(null));

        await expect(service.unlock(userId, unlockRequest)).rejects.toThrow();

        expect(unlockClient.lock).not.toHaveBeenCalled();
        await expect(firstValueFrom(service.cryptoReady$(userId))).resolves.toBe(true);
      });

      it("stays false when unlocking a locked client fails", async () => {
        service = createService();
        unlockClient.unlock.mockRejectedValue(new Error("wrong password"));

        await expect(service.unlock(userId, unlockRequest)).rejects.toThrow("wrong password");

        await expect(firstValueFrom(service.cryptoReady$(userId))).resolves.toBe(false);
      });

      it("becomes false when unlocking a ready client sets a fresh user key", async () => {
        await startUnlocked();
        unlockClient.unlock.mockResolvedValueOnce(undefined);
        const tracker = new ObservableTracker(service.cryptoReady$(userId));

        await service.unlock(userId, unlockRequest);

        expect(tracker.emissions).toEqual([true, false]);
      });

      it("stays false when a lock lands between unlock and applying no organization keys", async () => {
        service = createService();
        await service.unlock(userId, unlockRequest);
        await service.lock(userId);

        await expect(service.setOrgKeys(userId, {})).rejects.toMatchObject(unavailable("locked"));

        await expect(firstValueFrom(service.cryptoReady$(userId))).resolves.toBe(false);
        expect(crypto.initialize_org_crypto).not.toHaveBeenCalled();
      });

      it("becomes false on lock", async () => {
        await startUnlocked();

        await service.lock(userId);

        await expect(firstValueFrom(service.cryptoReady$(userId))).resolves.toBe(false);
      });

      it("becomes false on logout", async () => {
        await startUnlocked();

        await service.logout(userId);
        await settle();

        await expect(firstValueFrom(service.cryptoReady$(userId))).resolves.toBe(false);
      });

      it("rejects organization keys pushed to a locked client as locked", async () => {
        service = createService();
        await service.unlock(userId, unlockRequest);
        await service.lock(userId);

        await expect(
          service.setOrgKeys(userId, {
            [Utils.newGuid() as OrganizationId]: "2.org-key" as UnsignedSharedKey,
          }),
        ).rejects.toMatchObject(unavailable("locked"));

        expect(crypto.initialize_org_crypto).not.toHaveBeenCalled();
        await expect(firstValueFrom(service.cryptoReady$(userId))).resolves.toBe(false);
      });

      it("emits false on logout, then the readiness of the fresh client after the next login", async () => {
        await startUnlocked();
        const tracker = new ObservableTracker(service.cryptoReady$(userId));
        await tracker.pauseUntilReceived(1);
        await service.logout(userId);
        await logOut();
        const secondClient = createMockClient();
        sdkClientFactory.createSdkClient.mockResolvedValue(secondClient);

        hasAccessToken$.next(true);
        await settle();
        await service.unlock(userId, unlockRequest);
        await service.setOrgKeys(userId, {});

        expect(tracker.emissions).toEqual([true, false, true]);
        const rc = await firstValueFrom(service.userClient$(userId));
        using ref = rc.take();
        expect(ref.value).toBe(secondClient);
      });

      it("stays false and rejects as missing when there is no client to apply the organization keys to", async () => {
        hasAccessToken$.next(false);
        service = createService();

        await expect(service.setOrgKeys(userId, {})).rejects.toMatchObject(unavailable("missing"));

        await expect(firstValueFrom(service.cryptoReady$(userId))).resolves.toBe(false);
        expect(crypto.initialize_org_crypto).not.toHaveBeenCalled();
      });

      it("stays false and rejects as missing after logout while the disposed client is still referenced", async () => {
        service = createService();
        const rc = await firstValueFrom(service.userClient$(userId));
        using ref = rc.take();
        await service.logout(userId);
        await logOut();

        await expect(service.setOrgKeys(userId, {})).rejects.toMatchObject(unavailable("missing"));

        expect(rc.isMarkedForDisposal).toBe(true);
        expect(ref.value).toBe(mockClient);
        await expect(firstValueFrom(service.cryptoReady$(userId))).resolves.toBe(false);
        expect(crypto.initialize_org_crypto).not.toHaveBeenCalled();
      });

      describe("given applying the organization keys fails", () => {
        const orgKeysError = new Error("org keys failed");

        it("locks a client that is finishing an unlock, stays false and rejects", async () => {
          service = createService();
          await service.unlock(userId, unlockRequest);
          unlockClient.lock.mockClear();
          crypto.initialize_org_crypto.mockRejectedValue(orgKeysError);

          await expect(service.setOrgKeys(userId, {})).rejects.toBe(orgKeysError);

          expect(unlockClient.lock).toHaveBeenCalledTimes(1);
          await expect(firstValueFrom(service.cryptoReady$(userId))).resolves.toBe(false);
        });

        it("rejects with the original error and logs when locking also fails", async () => {
          service = createService();
          await service.unlock(userId, unlockRequest);
          crypto.initialize_org_crypto.mockRejectedValue(orgKeysError);
          unlockClient.lock.mockRejectedValue(new Error("clear failed"));

          await expect(service.setOrgKeys(userId, {})).rejects.toBe(orgKeysError);

          expect(logService.error).toHaveBeenCalled();
          await expect(firstValueFrom(service.cryptoReady$(userId))).resolves.toBe(false);
        });

        it("leaves a ready client unlocked and ready, and rejects", async () => {
          await startUnlocked();
          unlockClient.lock.mockClear();
          crypto.initialize_org_crypto.mockRejectedValue(orgKeysError);
          const tracker = new ObservableTracker(service.cryptoReady$(userId));

          await expect(service.setOrgKeys(userId, {})).rejects.toBe(orgKeysError);

          expect(unlockClient.lock).not.toHaveBeenCalled();
          expect(tracker.emissions).toEqual([true]);
        });
      });
    });

    /** Simulates the rest of logout removing the user's access token. */
    async function logOut(): Promise<void> {
      hasAccessToken$.next(false);
      await settle();
    }
  });
});

function configWithFlags(featureStates: Record<string, boolean>): ServerConfig {
  return new ServerConfig(new ServerConfigData({ featureStates }));
}

function unlockError(variant: UnlockError["variant"]): UnlockError {
  return Object.assign(new Error(variant), { name: "UnlockError" as const, variant });
}

function createMockClient(): MockProxy<PasswordManagerClient> {
  const client = mock<PasswordManagerClient>();
  client.crypto.mockReturnValue(mock());
  client.unlock.mockReturnValue(mock<UnlockClient>());
  client.platform.mockReturnValue({
    state: jest.fn().mockReturnValue(mock()),
    load_flags: jest.fn().mockReturnValue(mock()),
    free: mock(),
    [Symbol.dispose]: jest.fn(),
  });
  client.km_state_bridge.mockReturnValue({
    register_bridge_impl: jest.fn(),
    free: mock(),
    [Symbol.dispose]: jest.fn(),
  } as any);
  return client;
}

/** Matches a {@link SdkClientUnavailableError} with the given reason. */
function unavailable(reason: SdkClientUnavailableError["reason"]) {
  return expect.objectContaining({ constructor: SdkClientUnavailableError, reason });
}
