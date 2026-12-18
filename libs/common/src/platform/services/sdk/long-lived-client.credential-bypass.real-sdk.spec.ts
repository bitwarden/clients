import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, defer, firstValueFrom, from, map, Observable, of } from "rxjs";

// This import has been flagged as unallowed for this class. It may be involved in a circular dependency loop.
// eslint-disable-next-line no-restricted-imports
import {
  BiometricsService,
  BiometricStateService,
  KdfConfigService,
  KeyService,
} from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import { LocalUserDataKey, PBKDF2KdfConfig, SymmetricCryptoKey } from "@bitwarden/legacy-crypto";
import { Measurement } from "@bitwarden/logging";
import { DefaultManagedSettingsService } from "@bitwarden/managed-settings";
import {
  Collection,
  CollectionType,
  EncString,
  InitUserCryptoMethod,
  InitUserCryptoRequest,
  MasterPasswordUnlockData as SdkMasterPasswordUnlockData,
  PasswordManagerClient,
  PublicKeyEncryptionAlgorithm,
  PureCrypto,
  UnsignedSharedKey,
  WrappedAccountCryptographicState,
} from "@bitwarden/sdk-internal";
import { StateEventRunnerService } from "@bitwarden/state";
import {
  AutoUnlockService,
  DefaultLockService,
  DefaultUnlockService,
  LockSource,
  UnlockMethod,
} from "@bitwarden/unlock";

import { FakeAccountService, FakeStateProvider, mockAccountServiceWith } from "../../../../spec";
import { ApiService } from "../../../abstractions/api.service";
import { AuthService } from "../../../auth/abstractions/auth.service";
import { TokenService } from "../../../auth/abstractions/token.service";
import { AuthenticationStatus } from "../../../auth/enums/authentication-status";
import { LogoutService } from "../../../auth/logout";
import { DeviceType } from "../../../enums";
import { FeatureFlag } from "../../../enums/feature-flag.enum";
import { AccountCryptographicStateService } from "../../../key-management/account-cryptography/account-cryptographic-state.service";
import { InternalMasterPasswordServiceAbstraction } from "../../../key-management/master-password/abstractions/master-password.service.abstraction";
import { MasterPasswordUnlockData } from "../../../key-management/master-password/types/master-password.types";
import { ProcessReloadServiceAbstraction } from "../../../key-management/process-reload";
import { JsWasmStateBridge } from "../../../key-management/state-bridge";
import { USER_KEY } from "../../../key-management/state-definitions";
import { V2UpgradeTokenStateService } from "../../../key-management/upgrade-token/abstractions/v2-upgrade-token-state.service.abstraction";
import { VaultTimeoutSettingsService } from "../../../key-management/vault-timeout";
import { OrganizationId, UserId } from "../../../types/guid";
import { CipherService } from "../../../vault/abstractions/cipher.service";
import { FolderService } from "../../../vault/abstractions/folder/folder.service.abstraction";
import { AppIdService } from "../../abstractions/app-id.service";
import { ConfigService } from "../../abstractions/config/config.service";
import { Environment, EnvironmentService } from "../../abstractions/environment.service";
import { LogService } from "../../abstractions/log.service";
import { MessagingService } from "../../abstractions/messaging.service";
import { PlatformUtilsService } from "../../abstractions/platform-utils.service";
import { RegisterSdkService } from "../../abstractions/sdk/register-sdk.service";
import { SdkLoadService } from "../../abstractions/sdk/sdk-load.service";
import { asUuid, SdkUnlockRequest } from "../../abstractions/sdk/sdk.service";
import { SystemService } from "../../abstractions/system.service";
import { Utils } from "../../misc/utils";
import { LOCAL_USER_DATA_KEY } from "../key-state/local-user-data-key.state";

import { DefaultSdkClientFactory } from "./default-sdk-client-factory";
import { DefaultSdkService } from "./default-sdk.service";
import { UserClient } from "./user-client";

/**
 * The credentials always count on the long-lived client path, also when the client already holds
 * a user key. Tested against the real SDK.
 *
 * The SDK's `UnlockClient.unlock` returns `AlreadyUnlocked` before it reads the credentials when
 * the client holds any user key. A client can hold a user key while the app reports the user
 * locked: in the browser popup after the background locked, after an unlock that failed once the
 * SDK set the key, and after a lock that overlapped an unlock. These tests bring the client into
 * each of those states and check that a wrong PIN or master password is rejected there, with none
 * of the unlock's consequences, and that the correct one still unlocks.
 */

class TestSdkLoadService extends SdkLoadService {
  protected override load(): Promise<void> {
    return Promise.resolve();
  }
}

const EMAIL = "user@example.com";
const CORRECT_PIN = "1234";
const WRONG_PIN = "0000";
const CORRECT_PASSWORD = "correct horse battery staple";
const WRONG_PASSWORD = "not the password";

type TestOrganization = { id: OrganizationId; key: Uint8Array; sharedKey: UnsignedSharedKey };

/** A V1 account whose keys the SDK generates, protected by a real master password. */
class TestAccount {
  readonly userKey = PureCrypto.make_user_key_aes256_cbc_hmac();
  readonly kdf = PBKDF2KdfConfig.createDefault();
  private readonly privateKey = PureCrypto.make_public_key_encryption_private_key(
    PublicKeyEncryptionAlgorithm.RsaOaepSha1,
  );
  private readonly publicKey = PureCrypto.derive_public_key_encryption_public_key(this.privateKey);
  readonly org = this.organization();
  readonly masterPasswordUnlockData: SdkMasterPasswordUnlockData = {
    kdf: this.kdf.toSdkConfig(),
    salt: EMAIL,
    masterKeyWrappedUserKey: PureCrypto.encrypt_user_key_with_master_password(
      this.userKey,
      CORRECT_PASSWORD,
      EMAIL,
      this.kdf.toSdkConfig(),
    ) as EncString,
  };

  get userKeyB64(): string {
    return Utils.fromBufferToB64(this.userKey);
  }

  get cryptographicState(): WrappedAccountCryptographicState {
    return {
      V1: {
        private_key: PureCrypto.wrap_public_key_encryption_private_key(
          this.privateKey,
          this.userKey,
        ) as EncString,
      },
    };
  }

  pinMethod(pin: string): InitUserCryptoMethod {
    return { pinState: { pin } };
  }

  passwordMethod(password: string): InitUserCryptoMethod {
    return {
      masterPasswordUnlock: {
        password,
        master_password_unlock: this.masterPasswordUnlockData,
      },
    };
  }

  decryptedKeyMethod(): InitUserCryptoMethod {
    return { decryptedKey: { decrypted_user_key: this.userKeyB64 } };
  }

  /** The request `UserClient.unlock` receives once `DefaultSdkService.unlock` completed it. */
  request(userId: UserId, method: InitUserCryptoMethod): InitUserCryptoRequest {
    return {
      userId: asUuid(userId),
      accountCryptographicState: this.cryptographicState,
      method,
      email: EMAIL,
      kdfParams: this.kdf.toSdkConfig(),
    };
  }

  sdkRequest(userId: UserId, method: InitUserCryptoMethod): SdkUnlockRequest {
    return { userId: asUuid(userId), accountCryptographicState: this.cryptographicState, method };
  }

  private organization(): TestOrganization {
    const key = PureCrypto.make_user_key_aes256_cbc_hmac();
    return {
      id: Utils.newGuid() as OrganizationId,
      key,
      sharedKey: PureCrypto.encapsulate_key_unsigned(key, this.publicKey) as UnsignedSharedKey,
    };
  }
}

/** Decrypts a collection name encrypted with the organization key, which needs that key. */
function decryptCollectionName(client: PasswordManagerClient, org: TestOrganization): string {
  const collection: Collection = {
    id: asUuid(Utils.newGuid()),
    organizationId: asUuid(org.id),
    name: PureCrypto.symmetric_encrypt_string("Engineering", org.key) as EncString,
    externalId: undefined,
    hidePasswords: false,
    readOnly: false,
    manage: false,
    defaultUserCollectionEmail: undefined,
    type: CollectionType.SharedCollection,
  };
  return client.vault().collections().decrypt(collection).name;
}

async function setPin(client: PasswordManagerClient, pin: string): Promise<void> {
  // "AfterFirstUnlock" is the PIN type that suppresses the process reload after a lock.
  await client.user_crypto_management().pin_settings().set_pin(pin, "AfterFirstUnlock");
}

/** A promise with its resolve function, to hold an async step until the test releases it. */
function gate(): { promise: Promise<void>; open: () => void } {
  let open!: () => void;
  const promise = new Promise<void>((resolve) => (open = resolve));
  return { promise, open };
}

// The master password and PIN unlocks run the real KDF.
jest.setTimeout(30_000);

beforeAll(async () => {
  await new TestSdkLoadService().loadAndInit();
});

describe("UserClient with the real SDK: a locked client that holds a user key", () => {
  let userId: UserId;
  let stateProvider: FakeStateProvider;
  let account: TestAccount;
  let user: UserClient;

  beforeEach(async () => {
    userId = Utils.newGuid() as UserId;
    stateProvider = new FakeStateProvider(mockAccountServiceWith(userId, { email: EMAIL }));
    account = new TestAccount();
    user = new UserClient(
      userId,
      async () => {
        const client = await new DefaultSdkClientFactory().createSdkClient(
          { get_access_token: () => Promise.resolve(undefined) },
          undefined,
          await firstValueFrom(new DefaultManagedSettingsService(SdkLoadService.Ready).client$),
        );
        client.km_state_bridge().register_bridge_impl(new JsWasmStateBridge(stateProvider, userId));
        return client;
      },
      mock<LogService>(),
    );

    // A real PIN is set, so that a wrong PIN is rejected for being wrong, not for a missing PIN.
    await user.unlock(account.request(userId, account.passwordMethod(CORRECT_PASSWORD)));
    {
      using ref = (await user.client()).take();
      await setPin(ref.value, CORRECT_PIN);
    }
    await user.lock();
    expect(user.kind).toBe("locked");
  });

  afterEach(() => {
    user.dispose();
  });

  /** Sets a user key in the SDK client without going through UserClient, so it stays `locked`. */
  async function keyTheSdkBehindTheUserClient(): Promise<void> {
    using ref = (await user.client()).take();
    await ref.value
      .crypto()
      .initialize_user_crypto(account.request(userId, account.decryptedKeyMethod()));
  }

  async function sdkHoldsUserKey(): Promise<boolean> {
    using ref = (await user.client()).take();
    try {
      await ref.value.crypto().get_user_encryption_key();
      return true;
    } catch {
      return false;
    }
  }

  describe("negative control: no user key in the SDK", () => {
    it("rejects a wrong PIN and stays locked", async () => {
      await expect(
        user.unlock(account.request(userId, account.pinMethod(WRONG_PIN))),
      ).rejects.toMatchObject({ variant: "EncryptionSettings" });

      expect(user.kind).toBe("locked");
      expect(await sdkHoldsUserKey()).toBe(false);
    });

    it("rejects a wrong master password and stays locked", async () => {
      await expect(
        user.unlock(account.request(userId, account.passwordMethod(WRONG_PASSWORD))),
      ).rejects.toMatchObject({ variant: "EncryptionSettings" });

      expect(user.kind).toBe("locked");
      expect(await sdkHoldsUserKey()).toBe(false);
    });

    it("accepts the correct PIN, so the PIN setup itself works", async () => {
      await user.unlock(account.request(userId, account.pinMethod(CORRECT_PIN)));

      expect(user.kind).toBe("unlocked");
    });
  });

  describe("the SDK holds a user key while the UserClient is locked", () => {
    beforeEach(async () => {
      await keyTheSdkBehindTheUserClient();
      expect(user.kind).toBe("locked");
      expect(await sdkHoldsUserKey()).toBe(true);
    });

    it("rejects a wrong PIN when the locked client still holds a user key", async () => {
      await expect(
        user.unlock(account.request(userId, account.pinMethod(WRONG_PIN))),
      ).rejects.toMatchObject({ variant: "EncryptionSettings" });

      expect(user.kind).toBe("locked");
      expect(await sdkHoldsUserKey()).toBe(false);
    });

    it("rejects a wrong master password when the locked client still holds a user key", async () => {
      await expect(
        user.unlock(account.request(userId, account.passwordMethod(WRONG_PASSWORD))),
      ).rejects.toMatchObject({ variant: "EncryptionSettings" });

      expect(user.kind).toBe("locked");
      expect(await sdkHoldsUserKey()).toBe(false);
    });

    it("accepts the correct PIN when the locked client still holds a user key", async () => {
      await user.unlock(account.request(userId, account.pinMethod(CORRECT_PIN)));

      expect(user.kind).toBe("unlocked");
      expect(await sdkHoldsUserKey()).toBe(true);
    });
  });
});

/**
 * One JavaScript context (web, or the popup or background of the browser extension): its own
 * `DefaultSdkService` with the flag on, its own `DefaultUnlockService`, and the state it shares
 * with the other contexts.
 */
class TestContext {
  readonly service: DefaultSdkService;
  readonly unlockService: RecordingUnlockService;
  readonly autoUnlockService = mock<AutoUnlockService>();
  readonly onUnlockAction = jest.fn((_u: UserId, _k: SymmetricCryptoKey, _m: UnlockMethod) =>
    Promise.resolve(),
  );
  readonly kdfConfigService: MockProxy<KdfConfigService> = mock<KdfConfigService>();

  constructor(
    readonly userId: UserId,
    readonly account: TestAccount,
    readonly accountService: FakeAccountService,
    readonly stateProvider: FakeStateProvider,
    hasAccessToken$: Observable<boolean>,
  ) {
    const environment = mock<Environment>();
    environment.getApiUrl.mockReturnValue("https://api.example.com");
    environment.getIdentityUrl.mockReturnValue("https://identity.example.com");
    const environmentService = mock<EnvironmentService>();
    environmentService.environment$ = new BehaviorSubject(environment);
    environmentService.getEnvironment$.mockReturnValue(new BehaviorSubject(environment));

    const platformUtilsService = mock<PlatformUtilsService>();
    platformUtilsService.getDevice.mockReturnValue(DeviceType.ChromeExtension);
    platformUtilsService.getApplicationVersionNumber.mockResolvedValue("2026.12.0");

    this.kdfConfigService.getKdfConfig$.mockReturnValue(of(account.kdf));

    const configService = mock<ConfigService>();
    configService.userCachedFeatureFlag$
      .calledWith(FeatureFlag.PM31844_LongLivedSdkClient, userId)
      .mockReturnValue(of(true));
    configService.serverConfig$ = new BehaviorSubject(null);
    configService.userCachedSdkFeatureFlags$.mockReturnValue(of(new Map()));

    const upgradeTokenStateService = mock<V2UpgradeTokenStateService>();
    upgradeTokenStateService.v2UpgradeToken$.mockReturnValue(of(null));

    const appIdService = mock<AppIdService>();
    appIdService.getAppId.mockResolvedValue("app-id");

    const tokenService = mock<TokenService>();
    tokenService.hasAccessToken$.calledWith(userId).mockReturnValue(hasAccessToken$);

    this.service = new DefaultSdkService(
      new DefaultSdkClientFactory(),
      environmentService,
      platformUtilsService,
      accountService,
      () => this.kdfConfigService,
      () => mock<KeyService>(),
      () => mock<AccountCryptographicStateService>(),
      () => mock<ApiService>(),
      stateProvider,
      () => configService,
      upgradeTokenStateService,
      new DefaultManagedSettingsService(SdkLoadService.Ready),
      appIdService,
      mock<LogService>({ startMeasurement: () => mock<Measurement>() }),
      () => tokenService,
      "test-user-agent",
    );
    this.service.init();

    const accountCryptographicStateService = mock<AccountCryptographicStateService>();
    accountCryptographicStateService.accountCryptographicState$.mockReturnValue(
      of(account.cryptographicState),
    );
    const masterPasswordService = mock<InternalMasterPasswordServiceAbstraction>();
    masterPasswordService.masterPasswordUnlockData$.mockReturnValue(
      of(MasterPasswordUnlockData.fromSdk(account.masterPasswordUnlockData)),
    );
    const biometricStateService = mock<BiometricStateService>();
    biometricStateService.biometricUnlockEnabled$.mockReturnValue(of(false));
    const keyService = mock<KeyService>();
    keyService.buildSdkUnlockData.mockResolvedValue({
      request: account.sdkRequest(userId, account.decryptedKeyMethod()),
      orgKeys: { [account.org.id]: account.org.sharedKey },
    });

    this.unlockService = new RecordingUnlockService(
      mock<RegisterSdkService>(),
      accountCryptographicStateService,
      mock<KdfConfigService>(),
      accountService,
      masterPasswordService,
      stateProvider,
      mock<LogService>({ startMeasurement: () => mock<Measurement>() }),
      mock<BiometricsService>(),
      biometricStateService,
      upgradeTokenStateService,
      keyService,
      this.service,
      this.autoUnlockService,
    );
    this.unlockService.registerOnUnlockAction(this.onUnlockAction);
  }

  /** The kind of the user's `UserClient`, read from the service's private registry. */
  get clientKind(): string | undefined {
    return (this.service as any).userClients.get(this.userId)?.kind;
  }

  async client(): Promise<PasswordManagerClient> {
    return (await firstValueFrom(this.service.userClient$(this.userId))).take().value;
  }

  async cryptoReady(): Promise<boolean> {
    return await firstValueFrom(this.service.cryptoReady$(this.userId));
  }

  async sdkUserKeyB64(): Promise<string | null> {
    try {
      return await (await this.client()).crypto().get_user_encryption_key();
    } catch {
      return null;
    }
  }

  async decryptOrgData(): Promise<string> {
    return decryptCollectionName(await this.client(), this.account.org);
  }
}

/**
 * Records what the unlock announces to the other context of the same client, as
 * `CrossContextUnlockService` sends it (`userKeyB64` is the key the peer then uses).
 */
class RecordingUnlockService extends DefaultUnlockService {
  readonly announced: { userId: UserId; userKeyB64: string; method: UnlockMethod }[] = [];

  protected override async runUnlockActionInOtherProcess(
    userId: UserId,
    userKey: SymmetricCryptoKey,
    method: UnlockMethod,
  ): Promise<void> {
    this.announced.push({ userId, userKeyB64: userKey.toBase64(), method });
  }
}

/**
 * The real `DefaultLockService` bound to one context's `SdkService`. The auth status follows
 * `USER_KEY` in shared state, as `AuthService.authStatusFor$` does through `KeyService.userKey$`,
 * and the "lock" state event clears `USER_KEY`, as its `clearOn: ["lock"]` does. The process
 * reload is a no-op: it stands for a suppressed reload (another account unlocked, or an
 * after-first-unlock PIN, see `DefaultProcessReloadService.reloadProcess`).
 */
function createLockService(
  context: TestContext,
  options: { beforeWipe?: () => Promise<void> } = {},
): {
  lockService: DefaultLockService;
  processReloadService: MockProxy<ProcessReloadServiceAbstraction>;
} {
  const { stateProvider } = context;
  const authService = mock<AuthService>();
  authService.authStatusFor$.mockImplementation((id: UserId) =>
    stateProvider
      .getUserState$(USER_KEY, id)
      .pipe(
        map((key) => (key == null ? AuthenticationStatus.Locked : AuthenticationStatus.Unlocked)),
      ),
  );
  const vaultTimeoutSettingsService = mock<VaultTimeoutSettingsService>();
  vaultTimeoutSettingsService.canLock.mockResolvedValue(true);
  const folderService = mock<FolderService>();
  folderService.clearDecryptedFolderState.mockImplementation(async () => {
    await options.beforeWipe?.();
  });
  const stateEventRunnerService = mock<StateEventRunnerService>();
  stateEventRunnerService.handleEvent.mockImplementation(async (event, id) => {
    if (event === "lock") {
      await stateProvider.setUserState(USER_KEY, null, id as UserId);
    }
  });
  const processReloadService = mock<ProcessReloadServiceAbstraction>();

  const lockService = new DefaultLockService(
    context.accountService,
    mock<BiometricsService>(),
    vaultTimeoutSettingsService,
    mock<LogoutService>(),
    mock<MessagingService>(),
    folderService,
    stateEventRunnerService,
    mock<CipherService>(),
    authService,
    mock<SystemService>(),
    processReloadService,
    mock<LogService>({ mark: jest.fn() }),
    mock<KeyService>(),
    context.service,
  );
  return { lockService, processReloadService };
}

describe("DefaultUnlockService on the long-lived path with the real SDK: the credentials always count", () => {
  let userId: UserId;
  let account: TestAccount;
  let accountService: FakeAccountService;
  let stateProvider: FakeStateProvider;
  let hasAccessToken$: BehaviorSubject<boolean>;

  beforeEach(() => {
    userId = Utils.newGuid() as UserId;
    account = new TestAccount();
    accountService = mockAccountServiceWith(userId, { email: EMAIL });
    stateProvider = new FakeStateProvider(accountService);
    hasAccessToken$ = new BehaviorSubject(false);
  });

  afterEach(() => {
    // Removing the access token disposes every context's client.
    hasAccessToken$.next(false);
    jest.restoreAllMocks();
  });

  function newContext(): TestContext {
    return new TestContext(userId, account, accountService, stateProvider, hasAccessToken$);
  }

  async function storedUserKeyB64(): Promise<string | null> {
    return (await firstValueFrom(stateProvider.getUserState$(USER_KEY, userId)))?.keyB64 ?? null;
  }

  /** Logs in, unlocks with the master password, sets a PIN, and locks through the LockService. */
  async function unlockSetPinAndLock(context: TestContext): Promise<void> {
    await context.unlockService.unlockWithMasterPassword(userId, CORRECT_PASSWORD);
    await setPin(await context.client(), CORRECT_PIN);
    await createLockService(context).lockService.lock(userId, LockSource.Manual);
    context.autoUnlockService.setAutoUnlockKey.mockClear();
    context.onUnlockAction.mockClear();
    context.unlockService.announced.length = 0;
  }

  function clearRecordedSideEffects(context: TestContext): void {
    context.autoUnlockService.setAutoUnlockKey.mockClear();
    context.onUnlockAction.mockClear();
    context.unlockService.announced.length = 0;
  }

  /**
   * A rejected unlock leaves the context locked: the client holds no key and cannot decrypt
   * organization data, state has no user key, and no unlock side effect ran.
   */
  async function expectLockedWithoutSideEffects(context: TestContext): Promise<void> {
    expect(context.clientKind).toBe("locked");
    expect(await context.cryptoReady()).toBe(false);
    expect(await context.sdkUserKeyB64()).toBeNull();
    await expect(context.decryptOrgData()).rejects.toBeDefined();
    expect(await storedUserKeyB64()).toBeNull();
    expect(context.autoUnlockService.setAutoUnlockKey).not.toHaveBeenCalled();
    expect(context.onUnlockAction).not.toHaveBeenCalled();
    expect(context.unlockService.announced).toEqual([]);
  }

  /** A correct unlock makes the context ready and reports the user unlocked again. */
  async function expectUnlockedWithTheRealKey(context: TestContext): Promise<void> {
    expect(context.clientKind).toBe("ready");
    expect(await context.decryptOrgData()).toBe("Engineering");
    expect(await storedUserKeyB64()).toBe(account.userKeyB64);
    expect(context.unlockService.announced).toEqual([
      expect.objectContaining({ userId, userKeyB64: account.userKeyB64 }),
    ]);
  }

  describe("negative control: a context whose client holds no user key", () => {
    let context: TestContext;

    beforeEach(async () => {
      context = newContext();
      hasAccessToken$.next(true);
      await unlockSetPinAndLock(context);
      expect(context.clientKind).toBe("locked");
      expect(await context.sdkUserKeyB64()).toBeNull();
    });

    it("rejects a wrong PIN and runs no unlock side effects", async () => {
      await expect(context.unlockService.unlockWithPin(userId, WRONG_PIN)).rejects.toBeDefined();

      expect(context.clientKind).toBe("locked");
      expect(await context.cryptoReady()).toBe(false);
      expect(context.autoUnlockService.setAutoUnlockKey).not.toHaveBeenCalled();
      expect(context.onUnlockAction).not.toHaveBeenCalled();
      expect(context.unlockService.announced).toEqual([]);
    });

    it("rejects a wrong master password and runs no unlock side effects", async () => {
      await expect(
        context.unlockService.unlockWithMasterPassword(userId, WRONG_PASSWORD),
      ).rejects.toBeDefined();

      expect(context.clientKind).toBe("locked");
      expect(context.autoUnlockService.setAutoUnlockKey).not.toHaveBeenCalled();
      expect(context.unlockService.announced).toEqual([]);
    });

    it("accepts the correct PIN and reports the user unlocked", async () => {
      await context.unlockService.unlockWithPin(userId, CORRECT_PIN);

      expect(context.clientKind).toBe("ready");
      expect(await storedUserKeyB64()).toBe(account.userKeyB64);
    });
  });

  describe("a context that is unlocked, and the user unlocks it again", () => {
    let context: TestContext;

    beforeEach(async () => {
      context = newContext();
      hasAccessToken$.next(true);
      await unlockSetPinAndLock(context);
      await context.unlockService.unlockWithPin(userId, CORRECT_PIN);
      expect(context.clientKind).toBe("ready");
      expect(await storedUserKeyB64()).toBe(account.userKeyB64);
      clearRecordedSideEffects(context);
    });

    it("accepts the correct PIN again and stays unlocked", async () => {
      await context.unlockService.unlockWithPin(userId, CORRECT_PIN);

      await expectUnlockedWithTheRealKey(context);
    });

    it("rejects a wrong PIN and locks the client", async () => {
      await expect(context.unlockService.unlockWithPin(userId, WRONG_PIN)).rejects.toMatchObject({
        variant: "EncryptionSettings",
      });

      // Fails closed: the client gave up the key to check the PIN, and the SDK's lock also
      // cleared the user key from state.
      await expectLockedWithoutSideEffects(context);
    });
  });

  describe("path (b): an SDK unlock that fails after it set the user key", () => {
    let context: TestContext;

    beforeEach(async () => {
      context = newContext();
      hasAccessToken$.next(true);
      await unlockSetPinAndLock(context);

      // Injected state: the stored local user data key is wrapped with a different user key, so
      // the SDK's `on_unlock_handler` fails with `LocalUserDataKeyLoadFailed`. It runs after the
      // SDK set the user key in its store and copied it to state. (A failing state write cannot
      // stand in here: the SDK's state bridge panics on a JS exception instead of returning an
      // error, so `copy_user_key_to_state` has no error path in practice.)
      const otherUserKey = PureCrypto.make_user_key_aes256_cbc_hmac();
      await stateProvider.setUserState(
        LOCAL_USER_DATA_KEY,
        {
          [userId]: PureCrypto.wrap_symmetric_key(
            PureCrypto.make_user_key_aes256_cbc_hmac(),
            otherUserKey,
          ) as unknown as LocalUserDataKey,
        },
        userId,
      );

      await expect(context.unlockService.unlockWithPin(userId, CORRECT_PIN)).rejects.toMatchObject({
        variant: "EncryptionSettings",
      });
    });

    it("leaves the client locked while the SDK holds the user key and state has it too", async () => {
      // The precondition for the tests below.
      expect(context.clientKind).toBe("locked");
      expect(await context.cryptoReady()).toBe(false);
      expect(await context.sdkUserKeyB64()).toBe(account.userKeyB64);
      // The SDK copied the key to state before the failing step, so the app reports Unlocked
      // although the unlock rejected and no unlock side effect ran.
      expect(await storedUserKeyB64()).toBe(account.userKeyB64);
      expect(context.autoUnlockService.setAutoUnlockKey).not.toHaveBeenCalled();
    });

    it("rejects a wrong PIN when an earlier unlock failed after the SDK set the key", async () => {
      await expect(context.unlockService.unlockWithPin(userId, WRONG_PIN)).rejects.toMatchObject({
        variant: "EncryptionSettings",
      });

      await expectLockedWithoutSideEffects(context);
    });

    it("rejects a wrong master password when an earlier unlock failed after the SDK set the key", async () => {
      await expect(
        context.unlockService.unlockWithMasterPassword(userId, WRONG_PASSWORD),
      ).rejects.toMatchObject({ variant: "EncryptionSettings" });

      await expectLockedWithoutSideEffects(context);
    });
  });

  describe("path (c): a lock that overlaps an unlock", () => {
    it("rejects a wrong PIN after a lock that landed before the unlock reached the client", async () => {
      const context = newContext();
      hasAccessToken$.next(true);
      await unlockSetPinAndLock(context);

      // The unlock is held in DefaultSdkService.unlock at the awaits before UserClient.unlock.
      const kdfGate = gate();
      const reachedKdf = gate();
      context.kdfConfigService.getKdfConfig$.mockReturnValueOnce(
        defer(() => {
          reachedKdf.open();
          return from(kdfGate.promise.then(() => account.kdf));
        }),
      );
      // The lock is held after it locked the SDK client and before it wipes state.
      const wipeGate = gate();
      const reachedWipe = gate();
      const { lockService } = createLockService(context, {
        beforeWipe: async () => {
          reachedWipe.open();
          await wipeGate.promise;
        },
      });

      const unlock = context.unlockService.unlockWithPin(userId, CORRECT_PIN);
      await reachedKdf.promise;
      const lock = lockService.lock(userId, LockSource.VaultTimeout);
      await reachedWipe.promise;
      expect(context.clientKind).toBe("locked");

      kdfGate.open();
      await unlock;
      wipeGate.open();
      await lock;

      // The lock resolved, the user is reported locked, and the client is ready with the key.
      expect(await storedUserKeyB64()).toBeNull();
      expect(context.clientKind).toBe("ready");
      expect(await context.sdkUserKeyB64()).toBe(account.userKeyB64);

      clearRecordedSideEffects(context);

      await expect(context.unlockService.unlockWithPin(userId, WRONG_PIN)).rejects.toMatchObject({
        variant: "EncryptionSettings",
      });

      await expectLockedWithoutSideEffects(context);

      await context.unlockService.unlockWithPin(userId, CORRECT_PIN);

      await expectUnlockedWithTheRealKey(context);
    });
  });

  describe("path (a): browser, the lock runs in the background and the popup keeps its client", () => {
    it("rejects a wrong PIN and master password in the popup after the background locked the user", async () => {
      const popup = newContext();
      const background = newContext();
      hasAccessToken$.next(true);
      await background.client();

      // The user unlocks in the popup and sets an after-first-unlock PIN.
      await popup.unlockService.unlockWithMasterPassword(userId, CORRECT_PASSWORD);
      await setPin(await popup.client(), CORRECT_PIN);
      expect(popup.clientKind).toBe("ready");

      // The popup's ForegroundLockService asks the background, whose LockService locks with the
      // background's SdkService. The reload is suppressed by the after-first-unlock PIN.
      const { lockService, processReloadService } = createLockService(background);
      await lockService.lock(userId, LockSource.Manual);
      expect(processReloadService.reloadProcess).toHaveBeenCalled();

      expect(await storedUserKeyB64()).toBeNull();
      expect(background.clientKind).toBe("locked");
      // The popup's client was never locked.
      expect(popup.clientKind).toBe("ready");
      expect(await popup.cryptoReady()).toBe(true);
      expect(await popup.decryptOrgData()).toBe("Engineering");

      clearRecordedSideEffects(popup);

      await expect(popup.unlockService.unlockWithPin(userId, WRONG_PIN)).rejects.toMatchObject({
        variant: "EncryptionSettings",
      });
      await expectLockedWithoutSideEffects(popup);

      await expect(
        popup.unlockService.unlockWithMasterPassword(userId, WRONG_PASSWORD),
      ).rejects.toMatchObject({ variant: "EncryptionSettings" });
      await expectLockedWithoutSideEffects(popup);
    });

    it("accepts the correct PIN in the popup after the background locked the user", async () => {
      const popup = newContext();
      const background = newContext();
      hasAccessToken$.next(true);
      await background.client();
      await popup.unlockService.unlockWithMasterPassword(userId, CORRECT_PASSWORD);
      await setPin(await popup.client(), CORRECT_PIN);
      await createLockService(background).lockService.lock(userId, LockSource.Manual);
      expect(popup.clientKind).toBe("ready");
      expect(await storedUserKeyB64()).toBeNull();
      clearRecordedSideEffects(popup);

      await popup.unlockService.unlockWithPin(userId, CORRECT_PIN);

      await expectUnlockedWithTheRealKey(popup);
    });
  });
});
