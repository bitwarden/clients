import { mock } from "jest-mock-extended";
import { BehaviorSubject, firstValueFrom, lastValueFrom, of, toArray } from "rxjs";

// This import has been flagged as unallowed for this class. It may be involved in a circular dependency loop.
// eslint-disable-next-line no-restricted-imports
import { KdfConfigService, KeyService } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import { PBKDF2KdfConfig } from "@bitwarden/legacy-crypto";
import { Measurement } from "@bitwarden/logging";
import { DefaultManagedSettingsService } from "@bitwarden/managed-settings";
import {
  Collection,
  CollectionType,
  EncString,
  InitUserCryptoRequest,
  PasswordManagerClient,
  PlatformClient,
  PublicKeyEncryptionAlgorithm,
  PureCrypto,
  UnsignedSharedKey,
} from "@bitwarden/sdk-internal";

import { FakeStateProvider, mockAccountServiceWith } from "../../../../spec";
import { ApiService } from "../../../abstractions/api.service";
import { TokenService } from "../../../auth/abstractions/token.service";
import { DeviceType } from "../../../enums";
import { FeatureFlag } from "../../../enums/feature-flag.enum";
import { AccountCryptographicStateService } from "../../../key-management/account-cryptography/account-cryptographic-state.service";
import { JsWasmStateBridge } from "../../../key-management/state-bridge";
import { USER_KEY } from "../../../key-management/state-definitions";
import { V2UpgradeTokenStateService } from "../../../key-management/upgrade-token/abstractions/v2-upgrade-token-state.service.abstraction";
import { OrganizationId, UserId } from "../../../types/guid";
import { AppIdService } from "../../abstractions/app-id.service";
import { ConfigService } from "../../abstractions/config/config.service";
import { Environment, EnvironmentService } from "../../abstractions/environment.service";
import { LogService } from "../../abstractions/log.service";
import { PlatformUtilsService } from "../../abstractions/platform-utils.service";
import { SdkLoadService } from "../../abstractions/sdk/sdk-load.service";
import {
  asUuid,
  SdkClientUnavailableError,
  SdkUnlockRequest,
} from "../../abstractions/sdk/sdk.service";
import { Utils } from "../../misc/utils";

import { DefaultSdkClientFactory } from "./default-sdk-client-factory";
import { DefaultSdkService } from "./default-sdk.service";
import { UserClient } from "./user-client";

/**
 * Component tests of the long-lived client against the real SDK. The unit specs mock the SDK, so
 * these cover what only the SDK decides: which calls it accepts in which state, and what it writes
 * through the state bridge.
 */

class TestSdkLoadService extends SdkLoadService {
  protected override load(): Promise<void> {
    return Promise.resolve();
  }
}

/** A V1 account whose keys the SDK generates, so the tests need no stored vectors. */
class TestAccount {
  readonly userKey = PureCrypto.make_user_key_aes256_cbc_hmac();
  private readonly privateKey = PureCrypto.make_public_key_encryption_private_key(
    PublicKeyEncryptionAlgorithm.RsaOaepSha1,
  );
  private readonly publicKey = PureCrypto.derive_public_key_encryption_public_key(this.privateKey);

  get userKeyB64(): string {
    return Utils.fromBufferToB64(this.userKey);
  }

  /** The unlock request that {@link DefaultSdkService.unlock} completes with email and KDF. */
  sdkUnlockRequest(userId: UserId, userKey = this.userKey): SdkUnlockRequest {
    return {
      userId: asUuid(userId),
      accountCryptographicState: {
        V1: {
          private_key: PureCrypto.wrap_public_key_encryption_private_key(
            this.privateKey,
            userKey,
          ) as EncString,
        },
      },
      method: { decryptedKey: { decrypted_user_key: Utils.fromBufferToB64(userKey) } },
    };
  }

  unlockRequest(userId: UserId, userKey = this.userKey): InitUserCryptoRequest {
    return {
      ...this.sdkUnlockRequest(userId, userKey),
      email: "user@example.com",
      kdfParams: PBKDF2KdfConfig.createDefault().toSdkConfig(),
    };
  }

  /** An organization key shared with this account, as the server delivers it in a sync. */
  organization(): TestOrganization {
    const key = PureCrypto.make_user_key_aes256_cbc_hmac();
    return {
      id: Utils.newGuid() as OrganizationId,
      key,
      sharedKey: PureCrypto.encapsulate_key_unsigned(key, this.publicKey) as UnsignedSharedKey,
    };
  }
}

type TestOrganization = { id: OrganizationId; key: Uint8Array; sharedKey: UnsignedSharedKey };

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

async function createLockedClient(
  stateProvider: FakeStateProvider,
  userId: UserId,
): Promise<PasswordManagerClient> {
  const client = await new DefaultSdkClientFactory().createSdkClient(
    { get_access_token: () => Promise.resolve(undefined) },
    undefined,
    await firstValueFrom(new DefaultManagedSettingsService(SdkLoadService.Ready).client$),
  );
  client.km_state_bridge().register_bridge_impl(new JsWasmStateBridge(stateProvider, userId));
  return client;
}

beforeAll(async () => {
  await new TestSdkLoadService().loadAndInit();
});

describe("UserClient with the real SDK", () => {
  let userId: UserId;
  let stateProvider: FakeStateProvider;
  let account: TestAccount;
  let org: TestOrganization;
  let user: UserClient;

  beforeEach(async () => {
    userId = Utils.newGuid() as UserId;
    stateProvider = new FakeStateProvider(mockAccountServiceWith(userId));
    account = new TestAccount();
    org = account.organization();
    user = new UserClient(
      userId,
      () => createLockedClient(stateProvider, userId),
      mock<LogService>(),
    );
    await user.client();
  });

  afterEach(() => {
    user.dispose();
  });

  async function storedUserKey() {
    return await firstValueFrom(stateProvider.getUserState$(USER_KEY, userId));
  }

  async function userEncryptionKey(): Promise<string> {
    using ref = (await user.client()).take();
    return await ref.value.crypto().get_user_encryption_key();
  }

  async function decryptOrgCollectionName(): Promise<string> {
    using ref = (await user.client()).take();
    return decryptCollectionName(ref.value, org);
  }

  it("becomes ready after an unlock and the organization keys, and decrypts organization data", async () => {
    await user.unlock(account.unlockRequest(userId));
    expect(user.kind).toBe("unlocked");
    expect(await firstValueFrom(user.ready$)).toBe(false);

    await user.setOrgKeys({ [org.id]: org.sharedKey });

    expect(user.kind).toBe("ready");
    expect(await firstValueFrom(user.ready$)).toBe(true);
    expect(await userEncryptionKey()).toBe(account.userKeyB64);
    expect(await decryptOrgCollectionName()).toBe("Engineering");
    expect((await storedUserKey())?.keyB64).toBe(account.userKeyB64);
  });

  it("clears the user key in state on lock and unlocks the same client again", async () => {
    const unlocked = await user.unlock(account.unlockRequest(userId));
    await user.setOrgKeys({ [org.id]: org.sharedKey });

    await user.lock();

    expect(user.kind).toBe("locked");
    expect(await firstValueFrom(user.ready$)).toBe(false);
    expect((await storedUserKey()) ?? null).toBeNull();
    await expect(userEncryptionKey()).rejects.toThrow();
    await expect(decryptOrgCollectionName()).rejects.toThrow();

    const unlockedAgain = await user.unlock(account.unlockRequest(userId));
    await user.setOrgKeys({ [org.id]: org.sharedKey });

    expect(unlockedAgain).toBe(unlocked);
    expect(user.kind).toBe("ready");
    expect(await userEncryptionKey()).toBe(account.userKeyB64);
    expect(await decryptOrgCollectionName()).toBe("Engineering");
    expect((await storedUserKey())?.keyB64).toBe(account.userKeyB64);
  });

  it("rejects an unlock of an unlocked client with a different key, and locks the client", async () => {
    await user.unlock(account.unlockRequest(userId));
    const otherKey = PureCrypto.make_user_key_aes256_cbc_hmac();

    await expect(user.unlock(account.unlockRequest(userId, otherKey))).rejects.toMatchObject({
      variant: "EncryptionSettings",
    });

    expect(user.kind).toBe("locked");
    expect(await firstValueFrom(user.ready$)).toBe(false);
    // The failed SDK unlock leaves the other key in the store. The client is locked, so a later
    // unlock with that key is checked in full and rejected again.
    expect(await userEncryptionKey()).toBe(Utils.fromBufferToB64(otherKey));
    await expect(user.unlock(account.unlockRequest(userId, otherKey))).rejects.toMatchObject({
      variant: "EncryptionSettings",
    });
    expect(user.kind).toBe("locked");
  });

  it("unlocks a ready client again with the key it holds, and is ready once the org keys follow", async () => {
    await user.unlock(account.unlockRequest(userId));
    await user.setOrgKeys({ [org.id]: org.sharedKey });

    await expect(user.unlock(account.unlockRequest(userId))).resolves.toBeDefined();

    // The held keys were cleared and the request unlocked the client again.
    expect(user.kind).toBe("unlocked");
    expect(await firstValueFrom(user.ready$)).toBe(false);
    await user.setOrgKeys({ [org.id]: org.sharedKey });
    expect(user.kind).toBe("ready");
    expect(await decryptOrgCollectionName()).toBe("Engineering");
  });

  describe("given the client is locked", () => {
    it("lets the SDK itself accept an empty set of organization keys", async () => {
      // The reason setOrgKeys guards the locked state: the SDK alone would not reject this.
      using ref = (await user.client()).take();

      await expect(
        ref.value.crypto().initialize_org_crypto({ organizationKeys: new Map() }),
      ).resolves.toBeUndefined();
    });

    it.each([
      ["no organization keys", () => ({})],
      ["organization keys", () => ({ [org.id]: org.sharedKey })],
    ])("rejects %s and stays not ready", async (_, keys) => {
      await expect(user.setOrgKeys(keys())).rejects.toThrow(SdkClientUnavailableError);
      await expect(user.setOrgKeys(keys())).rejects.toMatchObject({ reason: "locked" });

      expect(user.kind).toBe("locked");
      expect(await firstValueFrom(user.ready$)).toBe(false);
    });

    it("rejects organization keys after a lock of a ready client", async () => {
      await user.unlock(account.unlockRequest(userId));
      await user.setOrgKeys({ [org.id]: org.sharedKey });
      await user.lock();

      await expect(user.setOrgKeys({})).rejects.toMatchObject({ reason: "locked" });

      expect(user.kind).toBe("locked");
      expect(await firstValueFrom(user.ready$)).toBe(false);
    });
  });
});

describe("DefaultSdkService on the long-lived path with the real SDK", () => {
  let userId: UserId;
  let account: TestAccount;
  let org: TestOrganization;
  let stateProvider: FakeStateProvider;
  let hasAccessToken$: BehaviorSubject<boolean>;
  let service: DefaultSdkService;

  beforeEach(() => {
    userId = Utils.newGuid() as UserId;
    account = new TestAccount();
    org = account.organization();

    const accountService = mockAccountServiceWith(userId, { email: "user@example.com" });
    stateProvider = new FakeStateProvider(accountService);

    const environment = mock<Environment>();
    environment.getApiUrl.mockReturnValue("https://api.example.com");
    environment.getIdentityUrl.mockReturnValue("https://identity.example.com");
    const environmentService = mock<EnvironmentService>();
    environmentService.environment$ = new BehaviorSubject(environment);
    environmentService.getEnvironment$.mockReturnValue(new BehaviorSubject(environment));

    const platformUtilsService = mock<PlatformUtilsService>();
    platformUtilsService.getDevice.mockReturnValue(DeviceType.ChromeExtension);
    platformUtilsService.getApplicationVersionNumber.mockResolvedValue("2026.12.0");

    const kdfConfigService = mock<KdfConfigService>();
    kdfConfigService.getKdfConfig$.mockReturnValue(of(PBKDF2KdfConfig.createDefault()));

    const configService = mock<ConfigService>();
    configService.userCachedFeatureFlag$
      .calledWith(FeatureFlag.PM31844_LongLivedSdkClient, userId)
      .mockReturnValue(of(true));
    configService.serverConfig$ = new BehaviorSubject(null);
    configService.userCachedSdkFeatureFlags$.mockReturnValue(of(new Map([["stored-flag", true]])));

    const upgradeTokenStateService = mock<V2UpgradeTokenStateService>();
    upgradeTokenStateService.v2UpgradeToken$.mockReturnValue(of(null));

    const appIdService = mock<AppIdService>();
    appIdService.getAppId.mockResolvedValue("app-id");

    hasAccessToken$ = new BehaviorSubject(false);
    const tokenService = mock<TokenService>();
    tokenService.hasAccessToken$.calledWith(userId).mockReturnValue(hasAccessToken$);

    service = new DefaultSdkService(
      new DefaultSdkClientFactory(),
      environmentService,
      platformUtilsService,
      accountService,
      () => kdfConfigService,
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
    service.init();
  });

  afterEach(() => {
    // Removing the access token disposes the user's client.
    hasAccessToken$.next(false);
    jest.restoreAllMocks();
  });

  it("follows a user from login through unlock and lock to logout", async () => {
    const loadFlags = jest.spyOn(PlatformClient.prototype, "load_flags");
    const ready: boolean[] = [];
    const readySubscription = service.cryptoReady$(userId).subscribe((r) => ready.push(r));

    hasAccessToken$.next(true);
    const emitted = lastValueFrom(service.userClient$(userId).pipe(toArray()));
    const client = await firstValueFrom(service.userClient$(userId));

    expect(loadFlags).toHaveBeenCalledWith(new Map([["stored-flag", true]]));

    const unlocked = await service.unlock(userId, account.sdkUnlockRequest(userId));
    expect(unlocked).toBe(client);
    expect(await firstValueFrom(service.cryptoReady$(userId))).toBe(false);

    await service.setOrgKeys(userId, { [org.id]: org.sharedKey });
    expect(await firstValueFrom(service.cryptoReady$(userId))).toBe(true);
    {
      using ref = client.take();
      expect(decryptCollectionName(ref.value, org)).toBe("Engineering");
    }

    await service.lock(userId);
    expect(await firstValueFrom(service.cryptoReady$(userId))).toBe(false);
    expect(
      (await firstValueFrom(stateProvider.getUserState$(USER_KEY, userId))) ?? null,
    ).toBeNull();

    hasAccessToken$.next(false);
    expect(await emitted).toEqual([client]);
    expect(client.isMarkedForDisposal).toBe(true);
    expect(await firstValueFrom(service.cryptoReady$(userId))).toBe(false);
    expect(ready).toEqual([false, true, false]);

    readySubscription.unsubscribe();
  });
});
