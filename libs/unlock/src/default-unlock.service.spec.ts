// Polyfill for Symbol.dispose required by the service's use of `using` keyword
import "core-js/proposals/explicit-resource-management";

import { mock } from "jest-mock-extended";
import { of } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AccountCryptographicStateService } from "@bitwarden/common/key-management/account-cryptography/account-cryptographic-state.service";
import { InternalMasterPasswordServiceAbstraction } from "@bitwarden/common/key-management/master-password/abstractions/master-password.service.abstraction";
import { V2UpgradeTokenStateService } from "@bitwarden/common/key-management/upgrade-token/abstractions/v2-upgrade-token-state.service.abstraction";
import { RegisterSdkService } from "@bitwarden/common/platform/abstractions/sdk/register-sdk.service";
import { SdkLoadService } from "@bitwarden/common/platform/abstractions/sdk/sdk-load.service";
import { SdkService } from "@bitwarden/common/platform/abstractions/sdk/sdk.service";
import { Rc } from "@bitwarden/common/platform/misc/reference-counting/rc";
import { USER_EVER_HAD_USER_KEY } from "@bitwarden/common/platform/services/key-state/user-key.state";
import { OrganizationId, UserId } from "@bitwarden/common/types/guid";
import { UserKey } from "@bitwarden/common/types/key";
import {
  BiometricsService,
  BiometricStateService,
  KdfConfigService,
  KeyService,
} from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import { CsprngArray, SymmetricCryptoKey } from "@bitwarden/legacy-crypto";
import { LogService } from "@bitwarden/logging";
import {
  EncString,
  PasswordManagerClient,
  PureCrypto,
  UnsignedSharedKey,
  V2UpgradeToken,
} from "@bitwarden/sdk-internal";
import { StateProvider } from "@bitwarden/state";

import { AutoUnlockService } from "./auto-unlock.service";
import { DefaultUnlockService } from "./default-unlock.service";
import { UnlockMethod } from "./unlock-method.enum";

const mockUserId = "b1e2d3c4-a1b2-c3d4-e5f6-a1b2c3d4e5f6" as UserId;
const mockEmail = "test@example.com";
const mockPin = "1234";
const mockMasterPassword = "master-password";
const mockKdfParams = { type: "pbkdf2" } as any;
const mockAccountCryptographicState = { some: "state" } as any;
const mockMasterPasswordUnlockData = { some: "unlockData", salt: "salt", kdf: "pbkdf2" } as any;
const mockV2UpgradeToken: V2UpgradeToken = {
  wrapped_user_key_1: "mockWrappedV1Key" as EncString,
  wrapped_user_key_2: "mockWrappedV2Key" as EncString,
};

describe("DefaultUnlockService", () => {
  const registerSdkService = mock<RegisterSdkService>();
  const accountCryptographicStateService = mock<AccountCryptographicStateService>();
  const kdfService = mock<KdfConfigService>();
  const accountService = mock<AccountService>();
  const masterPasswordService = mock<InternalMasterPasswordServiceAbstraction>();
  const stateProvider = mock<StateProvider>();
  const logService = mock<LogService>();
  const biometricsService = mock<BiometricsService>();
  const biometricStateService = mock<BiometricStateService>();
  const v2UpgradeTokenStateService = mock<V2UpgradeTokenStateService>();
  const keyService = mock<KeyService>();
  const sdkService = mock<SdkService>();
  const autoUnlockService = mock<AutoUnlockService>();

  let service: DefaultUnlockService;
  let mockSdkRef: any;
  let mockSdk: any;
  let mockCrypto: any;

  beforeEach(() => {
    jest.resetAllMocks();

    mockCrypto = {
      initialize_user_crypto: jest.fn().mockResolvedValue(undefined),
      get_user_encryption_key: jest
        .fn()
        .mockResolvedValue(new SymmetricCryptoKey(new Uint8Array(64) as CsprngArray).toBase64()),
    };

    mockSdkRef = {
      value: {
        crypto: jest.fn().mockReturnValue(mockCrypto),
      },
      [Symbol.dispose]: jest.fn(),
    };

    mockSdk = {
      take: jest.fn().mockReturnValue(mockSdkRef),
    };

    registerSdkService.registerClient$.mockReturnValue(of(mockSdk));
    accountCryptographicStateService.accountCryptographicState$.mockReturnValue(
      of(mockAccountCryptographicState),
    );
    kdfService.getKdfConfig$.mockReturnValue(of({ toSdkConfig: () => mockKdfParams } as any));
    accountService.accounts$ = of({
      [mockUserId]: { email: mockEmail },
    } as any);
    masterPasswordService.masterPasswordUnlockData$.mockReturnValue(
      of({ toSdk: () => mockMasterPasswordUnlockData } as any),
    );
    autoUnlockService.setAutoUnlockKey.mockResolvedValue(undefined);
    biometricsService.setBiometricProtectedUnlockKeyForUser.mockResolvedValue(undefined);
    biometricStateService.biometricUnlockEnabled$.mockReturnValue(of(true));
    v2UpgradeTokenStateService.v2UpgradeToken$.mockReturnValue(of(null));
    sdkService.unlock.mockResolvedValue(null);
    sdkService.rekey.mockResolvedValue(null);
    sdkService.setOrgKeys.mockResolvedValue(undefined);
    sdkService.cryptoReady$.mockReturnValue(of(true));
    keyService.buildSdkUnlockData.mockResolvedValue(null);

    Object.defineProperty(SdkLoadService, "Ready", {
      value: Promise.resolve(),
      writable: true,
      configurable: true,
    });

    jest.spyOn(PureCrypto, "derive_kdf_material").mockReturnValue(new Uint8Array(32));

    const mockStateUpdate = jest.fn().mockResolvedValue(undefined);
    stateProvider.getUser.mockReturnValue({ update: mockStateUpdate } as any);
    stateProvider.setUserState.mockResolvedValue(undefined);

    service = new DefaultUnlockService(
      registerSdkService,
      accountCryptographicStateService,
      kdfService,
      accountService,
      masterPasswordService,
      stateProvider,
      logService,
      biometricsService,
      biometricStateService,
      v2UpgradeTokenStateService,
      keyService,
      sdkService,
      autoUnlockService,
    );
  });

  describe("unlockWithPin", () => {
    it("calls SDK initialize_user_crypto with correct pin method", async () => {
      await service.unlockWithPin(mockUserId, mockPin);

      expect(mockCrypto.initialize_user_crypto).toHaveBeenCalledWith({
        userId: mockUserId,
        kdfParams: mockKdfParams,
        email: mockEmail,
        accountCryptographicState: mockAccountCryptographicState,
        method: {
          pinState: {
            pin: mockPin,
          },
        },
      });
    });

    it("forwards the persisted V2 upgrade token to initialize_user_crypto", async () => {
      v2UpgradeTokenStateService.v2UpgradeToken$.mockReturnValue(of(mockV2UpgradeToken));

      await service.unlockWithPin(mockUserId, mockPin);

      expect(v2UpgradeTokenStateService.v2UpgradeToken$).toHaveBeenCalledWith(mockUserId);
      expect(mockCrypto.initialize_user_crypto).toHaveBeenCalledWith(
        expect.objectContaining({ upgradeToken: mockV2UpgradeToken }),
      );
    });

    it("throws when SDK is not available", async () => {
      registerSdkService.registerClient$.mockReturnValue(of(null as any));

      await expect(service.unlockWithPin(mockUserId, mockPin)).rejects.toThrow("SDK not available");
    });

    it("sets unlock side effects after successful unlock", async () => {
      const userEncryptionKey = new SymmetricCryptoKey(new Uint8Array(64) as CsprngArray);
      mockCrypto.get_user_encryption_key.mockResolvedValue(userEncryptionKey.toBase64());

      await service.unlockWithPin(mockUserId, mockPin);

      expect(biometricsService.setBiometricProtectedUnlockKeyForUser).toHaveBeenCalledWith(
        mockUserId,
        expect.any(SymmetricCryptoKey),
      );
      expect(autoUnlockService.setAutoUnlockKey).toHaveBeenCalledWith(
        mockUserId,
        expect.objectContaining({ keyB64: userEncryptionKey.toBase64() }),
      );
      expect(stateProvider.setUserState).toHaveBeenCalledWith(
        USER_EVER_HAD_USER_KEY,
        true,
        mockUserId,
      );
    });
  });

  describe("unlockWithMasterPassword", () => {
    it("calls SDK initialize_user_crypto with correct master password method", async () => {
      await service.unlockWithMasterPassword(mockUserId, mockMasterPassword);

      expect(mockCrypto.initialize_user_crypto).toHaveBeenCalledWith({
        userId: mockUserId,
        kdfParams: mockKdfParams,
        email: mockEmail,
        accountCryptographicState: mockAccountCryptographicState,
        method: {
          masterPasswordUnlock: {
            password: mockMasterPassword,
            master_password_unlock: mockMasterPasswordUnlockData,
          },
        },
      });
    });

    it("forwards the persisted V2 upgrade token to initialize_user_crypto", async () => {
      v2UpgradeTokenStateService.v2UpgradeToken$.mockReturnValue(of(mockV2UpgradeToken));

      await service.unlockWithMasterPassword(mockUserId, mockMasterPassword);

      expect(v2UpgradeTokenStateService.v2UpgradeToken$).toHaveBeenCalledWith(mockUserId);
      expect(mockCrypto.initialize_user_crypto).toHaveBeenCalledWith(
        expect.objectContaining({ upgradeToken: mockV2UpgradeToken }),
      );
    });

    it("throws when SDK is not available", async () => {
      registerSdkService.registerClient$.mockReturnValue(of(null as any));

      await expect(
        service.unlockWithMasterPassword(mockUserId, mockMasterPassword),
      ).rejects.toThrow("SDK not available");
    });

    it("sets unlock side effects after successful unlock", async () => {
      const userEncryptionKey = new SymmetricCryptoKey(new Uint8Array(64) as CsprngArray);
      mockCrypto.get_user_encryption_key.mockResolvedValue(userEncryptionKey.toBase64());

      await service.unlockWithMasterPassword(mockUserId, mockMasterPassword);

      expect(biometricsService.setBiometricProtectedUnlockKeyForUser).toHaveBeenCalledWith(
        mockUserId,
        expect.any(SymmetricCryptoKey),
      );
      expect(autoUnlockService.setAutoUnlockKey).toHaveBeenCalledWith(
        mockUserId,
        expect.objectContaining({ keyB64: userEncryptionKey.toBase64() }),
      );
      expect(stateProvider.setUserState).toHaveBeenCalledWith(
        USER_EVER_HAD_USER_KEY,
        true,
        mockUserId,
      );
    });
  });

  describe("unlockWithBiometrics", () => {
    const mockUserKey = new SymmetricCryptoKey(new Uint8Array(64) as CsprngArray) as UserKey;

    it("calls SDK initialize_user_crypto with decrypted key from biometrics", async () => {
      biometricsService.unlockWithBiometricsForUser.mockResolvedValue(mockUserKey);

      await service.unlockWithBiometrics(mockUserId);

      expect(biometricsService.unlockWithBiometricsForUser).toHaveBeenCalledWith(mockUserId);
      expect(mockCrypto.initialize_user_crypto).toHaveBeenCalledWith({
        userId: mockUserId,
        kdfParams: mockKdfParams,
        email: mockEmail,
        accountCryptographicState: mockAccountCryptographicState,
        method: {
          decryptedKey: {
            decrypted_user_key: mockUserKey.toBase64(),
          },
        },
      });
    });

    it("forwards the persisted V2 upgrade token to initialize_user_crypto", async () => {
      biometricsService.unlockWithBiometricsForUser.mockResolvedValue(mockUserKey);
      v2UpgradeTokenStateService.v2UpgradeToken$.mockReturnValue(of(mockV2UpgradeToken));

      await service.unlockWithBiometrics(mockUserId);

      expect(v2UpgradeTokenStateService.v2UpgradeToken$).toHaveBeenCalledWith(mockUserId);
      expect(mockCrypto.initialize_user_crypto).toHaveBeenCalledWith(
        expect.objectContaining({ upgradeToken: mockV2UpgradeToken }),
      );
    });

    it("throws when biometrics returns null", async () => {
      biometricsService.unlockWithBiometricsForUser.mockResolvedValue(null);

      await expect(service.unlockWithBiometrics(mockUserId)).rejects.toThrow(
        "Failed to unlock with biometrics",
      );
    });

    it("throws when SDK is not available", async () => {
      biometricsService.unlockWithBiometricsForUser.mockResolvedValue(mockUserKey);
      registerSdkService.registerClient$.mockReturnValue(of(null as any));

      await expect(service.unlockWithBiometrics(mockUserId)).rejects.toThrow("SDK not available");
    });

    it("sets unlock side effects after successful unlock", async () => {
      biometricsService.unlockWithBiometricsForUser.mockResolvedValue(mockUserKey);
      const userEncryptionKey = new SymmetricCryptoKey(new Uint8Array(64) as CsprngArray);
      mockCrypto.get_user_encryption_key.mockResolvedValue(userEncryptionKey.toBase64());

      await service.unlockWithBiometrics(mockUserId);

      expect(biometricsService.setBiometricProtectedUnlockKeyForUser).toHaveBeenCalledWith(
        mockUserId,
        expect.any(SymmetricCryptoKey),
      );
      expect(autoUnlockService.setAutoUnlockKey).toHaveBeenCalledWith(
        mockUserId,
        expect.objectContaining({ keyB64: userEncryptionKey.toBase64() }),
      );
      expect(stateProvider.setUserState).toHaveBeenCalledWith(
        USER_EVER_HAD_USER_KEY,
        true,
        mockUserId,
      );
    });
  });

  describe("unlockWithKeyConnector", () => {
    const mockKeyConnectorUnlockData = {
      url: "https://key-connector.example.com",
      keyConnectorKeyWrappedUserKey: "mockKeyConnectorWrappedUserKey" as EncString,
    };

    it("calls SDK initialize_user_crypto with the key connector method", async () => {
      await service.unlockWithKeyConnector(mockUserId, mockKeyConnectorUnlockData);

      expect(mockCrypto.initialize_user_crypto).toHaveBeenCalledWith({
        userId: mockUserId,
        kdfParams: mockKdfParams,
        email: mockEmail,
        accountCryptographicState: mockAccountCryptographicState,
        method: {
          keyConnectorUrl: {
            url: mockKeyConnectorUnlockData.url,
            key_connector_key_wrapped_user_key:
              mockKeyConnectorUnlockData.keyConnectorKeyWrappedUserKey,
          },
        },
      });
    });

    it("forwards the persisted V2 upgrade token to initialize_user_crypto", async () => {
      v2UpgradeTokenStateService.v2UpgradeToken$.mockReturnValue(of(mockV2UpgradeToken));

      await service.unlockWithKeyConnector(mockUserId, mockKeyConnectorUnlockData);

      expect(v2UpgradeTokenStateService.v2UpgradeToken$).toHaveBeenCalledWith(mockUserId);
      expect(mockCrypto.initialize_user_crypto).toHaveBeenCalledWith(
        expect.objectContaining({ upgradeToken: mockV2UpgradeToken }),
      );
    });

    it("throws when SDK is not available", async () => {
      registerSdkService.registerClient$.mockReturnValue(of(null as any));

      await expect(
        service.unlockWithKeyConnector(mockUserId, mockKeyConnectorUnlockData),
      ).rejects.toThrow("SDK not available");
    });
  });

  describe("long-lived SDK client", () => {
    const liveUserKey = new SymmetricCryptoKey(new Uint8Array(64) as CsprngArray) as UserKey;
    let liveCrypto: { get_user_encryption_key: jest.Mock };

    /** The live client as `SdkService.unlock` returns it once it has unlocked. */
    function liveClient(): Rc<PasswordManagerClient> {
      liveCrypto = {
        get_user_encryption_key: jest.fn().mockResolvedValue(liveUserKey.toBase64()),
      };
      const liveRef = {
        value: { crypto: jest.fn().mockReturnValue(liveCrypto) },
        [Symbol.dispose]: jest.fn(),
      };
      return { take: jest.fn().mockReturnValue(liveRef) } as unknown as Rc<PasswordManagerClient>;
    }

    /** The long-lived client as `SdkService.unlock` returns it once it has unlocked. */
    function liveClient(): Rc<PasswordManagerClient> {
      liveCrypto = {
        get_user_encryption_key: jest.fn().mockResolvedValue(liveUserKey.toBase64()),
      };
      const liveRef = {
        value: { crypto: jest.fn().mockReturnValue(liveCrypto) },
        [Symbol.dispose]: jest.fn(),
      };
      return { take: jest.fn().mockReturnValue(liveRef) } as unknown as Rc<PasswordManagerClient>;
    }

    it("unlocks the long-lived client with the request built without email, KDF, or upgrade token", async () => {
      await service.unlockWithPin(mockUserId, mockPin);

      expect(sdkService.unlock).toHaveBeenCalledWith(mockUserId, {
        userId: mockUserId,
        accountCryptographicState: mockAccountCryptographicState,
        method: { pinState: { pin: mockPin } },
      });
    });

    it("falls back to the register client when the long-lived client is not used", async () => {
      sdkService.unlock.mockResolvedValue(null);

      await service.unlockWithPin(mockUserId, mockPin);

      expect(registerSdkService.registerClient$).toHaveBeenCalledWith(mockUserId);
      expect(mockCrypto.initialize_user_crypto).toHaveBeenCalled();
      expect(sdkService.unlock.mock.invocationCallOrder[0]).toBeLessThan(
        mockCrypto.initialize_user_crypto.mock.invocationCallOrder[0],
      );
    });

    it("reads the user key off the live client and skips the register client when it handles the unlock", async () => {
      sdkService.unlock.mockResolvedValue(liveClient());
      const action = jest.fn().mockResolvedValue(undefined);
      service.registerOnUnlockAction(action);

      await service.unlockWithPin(mockUserId, mockPin);

      expect(registerSdkService.registerClient$).not.toHaveBeenCalled();
      expect(mockCrypto.initialize_user_crypto).not.toHaveBeenCalled();
      expect(autoUnlockService.setAutoUnlockKey).toHaveBeenCalledWith(
        mockUserId,
        expect.objectContaining({ keyB64: liveUserKey.toBase64() }),
      );
      expect(keyService.buildSdkUnlockData).toHaveBeenCalledWith(
        mockUserId,
        expect.objectContaining({ keyB64: liveUserKey.toBase64() }),
      );
      expect(action).toHaveBeenCalledWith(
        mockUserId,
        expect.objectContaining({ keyB64: liveUserKey.toBase64() }),
        UnlockMethod.Pin,
      );
      expect(sdkService.lock).not.toHaveBeenCalled();
    });

    it("locks the live client and rethrows when reading the user key off it fails", async () => {
      sdkService.unlock.mockResolvedValue(liveClient());
      sdkService.lock.mockResolvedValue(undefined);
      const error = new Error("no user key");
      liveCrypto.get_user_encryption_key.mockRejectedValue(error);

      await expect(service.unlockWithPin(mockUserId, mockPin)).rejects.toBe(error);

      expect(sdkService.lock).toHaveBeenCalledWith(mockUserId);
      expect(sdkService.setOrgKeys).not.toHaveBeenCalled();
    });

    it("locks the live client and rethrows when an unlock side effect fails", async () => {
      sdkService.unlock.mockResolvedValue(liveClient());
      sdkService.lock.mockResolvedValue(undefined);
      const error = new Error("biometric key write failed");
      biometricsService.setBiometricProtectedUnlockKeyForUser.mockRejectedValue(error);

      await expect(service.unlockWithPin(mockUserId, mockPin)).rejects.toBe(error);

      expect(sdkService.lock).toHaveBeenCalledWith(mockUserId);
      expect(sdkService.setOrgKeys).not.toHaveBeenCalled();
    });

    it("locks the live client and rethrows when applying the organization keys fails", async () => {
      sdkService.unlock.mockResolvedValue(liveClient());
      sdkService.lock.mockResolvedValue(undefined);
      const error = new Error("org keys failed");
      sdkService.setOrgKeys.mockRejectedValue(error);

      await expect(service.unlockWithPin(mockUserId, mockPin)).rejects.toBe(error);

      expect(sdkService.lock).toHaveBeenCalledWith(mockUserId);
    });

    it("fails the unlock and locks the live client when a lock lands before the organization keys apply", async () => {
      sdkService.unlock.mockResolvedValue(liveClient());
      sdkService.lock.mockResolvedValue(undefined);
      // The lock cleared the client, so applying the organization keys leaves it not ready.
      sdkService.cryptoReady$.mockReturnValue(of(false));
      const action = jest.fn().mockResolvedValue(undefined);
      service.registerOnUnlockAction(action);
      const otherProcess = jest.spyOn(service as any, "runUnlockActionInOtherProcess");

      await expect(service.unlockWithPin(mockUserId, mockPin)).rejects.toThrow(
        "was locked during unlock",
      );

      expect(sdkService.setOrgKeys).toHaveBeenCalled();
      expect(sdkService.lock).toHaveBeenCalledWith(mockUserId);
      expect(action).not.toHaveBeenCalled();
      expect(otherProcess).not.toHaveBeenCalled();
    });

    it("leaves the live client unlocked and rethrows when an unlock action fails", async () => {
      sdkService.unlock.mockResolvedValue(liveClient());
      const error = new Error("unlock action failed");
      service.registerOnUnlockAction(jest.fn().mockRejectedValue(error));

      await expect(service.unlockWithPin(mockUserId, mockPin)).rejects.toBe(error);

      expect(sdkService.setOrgKeys).toHaveBeenCalled();
      expect(sdkService.lock).not.toHaveBeenCalled();
    });

    describe("given a key rotation", () => {
      const rotatedUserKey = new SymmetricCryptoKey(new Uint8Array(64) as CsprngArray) as UserKey;

      it("re-keys the live client and runs the side effects and unlock actions with its key", async () => {
        sdkService.rekey.mockResolvedValue(liveClient());
        const action = jest.fn().mockResolvedValue(undefined);
        service.registerOnUnlockAction(action);
        const otherProcess = jest.spyOn(service as any, "runUnlockActionInOtherProcess");

        await service.unlockWithDecryptedUserKey(
          mockUserId,
          rotatedUserKey,
          UnlockMethod.KeyRotation,
        );

        expect(sdkService.rekey).toHaveBeenCalledWith(mockUserId, {
          userId: mockUserId,
          accountCryptographicState: mockAccountCryptographicState,
          method: { decryptedKey: { decrypted_user_key: rotatedUserKey.toSdk() } },
        });
        expect(sdkService.unlock).not.toHaveBeenCalled();
        expect(registerSdkService.registerClient$).not.toHaveBeenCalled();
        const liveKey = expect.objectContaining({ keyB64: liveUserKey.toBase64() });
        expect(autoUnlockService.setAutoUnlockKey).toHaveBeenCalledWith(mockUserId, liveKey);
        expect(biometricsService.setBiometricProtectedUnlockKeyForUser).toHaveBeenCalledWith(
          mockUserId,
          liveKey,
        );
        expect(sdkService.setOrgKeys).toHaveBeenCalled();
        expect(action).toHaveBeenCalledWith(mockUserId, liveKey, UnlockMethod.KeyRotation);
        expect(otherProcess).toHaveBeenCalledWith(mockUserId, liveKey, UnlockMethod.KeyRotation);
      });

      it("falls back to the register client when the live client is not used", async () => {
        await service.unlockWithDecryptedUserKey(
          mockUserId,
          rotatedUserKey,
          UnlockMethod.KeyRotation,
        );

        expect(sdkService.rekey).toHaveBeenCalled();
        expect(sdkService.unlock).not.toHaveBeenCalled();
        expect(registerSdkService.registerClient$).toHaveBeenCalledWith(mockUserId);
        expect(mockCrypto.initialize_user_crypto).toHaveBeenCalled();
      });

      it("unlocks rather than re-keys for any other method", async () => {
        await service.unlockWithDecryptedUserKey(mockUserId, rotatedUserKey);

        expect(sdkService.unlock).toHaveBeenCalled();
        expect(sdkService.rekey).not.toHaveBeenCalled();
      });
    });
  });

  describe("organization key push", () => {
    const orgKeys = { ["org-id" as OrganizationId]: "2.org-key" as UnsignedSharedKey };

    it("builds the unlock data from the unlocked user key and pushes its organization keys", async () => {
      const userEncryptionKey = new SymmetricCryptoKey(new Uint8Array(64) as CsprngArray);
      mockCrypto.get_user_encryption_key.mockResolvedValue(userEncryptionKey.toBase64());
      keyService.buildSdkUnlockData.mockResolvedValue({ request: {} as any, orgKeys });

      await service.unlockWithPin(mockUserId, mockPin);

      expect(keyService.buildSdkUnlockData).toHaveBeenCalledWith(
        mockUserId,
        expect.objectContaining({ keyB64: userEncryptionKey.toBase64() }),
      );
      expect(sdkService.setOrgKeys).toHaveBeenCalledWith(mockUserId, orgKeys);
    });

    it("pushes the organization keys before the unlock actions run", async () => {
      keyService.buildSdkUnlockData.mockResolvedValue({ request: {} as any, orgKeys });
      const action = jest.fn().mockResolvedValue(undefined);
      service.registerOnUnlockAction(action);

      await service.unlockWithPin(mockUserId, mockPin);

      expect(autoUnlockService.setAutoUnlockKey.mock.invocationCallOrder[0]).toBeLessThan(
        sdkService.setOrgKeys.mock.invocationCallOrder[0],
      );
      expect(sdkService.setOrgKeys.mock.invocationCallOrder[0]).toBeLessThan(
        action.mock.invocationCallOrder[0],
      );
    });

    it("warns and pushes empty organization keys when the unlock data is unavailable", async () => {
      keyService.buildSdkUnlockData.mockResolvedValue(null);

      await service.unlockWithPin(mockUserId, mockPin);

      expect(logService.warning).toHaveBeenCalled();
      expect(sdkService.setOrgKeys).toHaveBeenCalledWith(mockUserId, {});
    });

    it("logs, pushes empty organization keys, and completes the unlock when building the unlock data throws", async () => {
      keyService.buildSdkUnlockData.mockRejectedValue(new Error("private key decryption failed"));
      const action = jest.fn().mockResolvedValue(undefined);
      service.registerOnUnlockAction(action);

      await service.unlockWithPin(mockUserId, mockPin);

      expect(logService.error).toHaveBeenCalled();
      expect(sdkService.setOrgKeys).toHaveBeenCalledWith(mockUserId, {});
      expect(stateProvider.setUserState).toHaveBeenCalledWith(
        USER_EVER_HAD_USER_KEY,
        true,
        mockUserId,
      );
      expect(action).toHaveBeenCalled();
    });
  });

  describe("runOnUnlockActions", () => {
    it("runs the registered actions when the service performs an unlock", async () => {
      const userEncryptionKey = new SymmetricCryptoKey(new Uint8Array(64) as CsprngArray);
      mockCrypto.get_user_encryption_key.mockResolvedValue(userEncryptionKey.toBase64());
      const action = jest.fn().mockResolvedValue(undefined);
      service.registerOnUnlockAction(action);

      await service.unlockWithPin(mockUserId, mockPin);

      expect(action).toHaveBeenCalledWith(
        mockUserId,
        expect.any(SymmetricCryptoKey),
        UnlockMethod.Pin,
      );
    });

    it("emits on unlocked$ for both", async () => {
      const emissions: unknown[] = [];
      service.unlocked$.subscribe((e) => emissions.push(e));

      await service.unlockWithPin(mockUserId, mockPin);
      await service.runOnUnlockActions(
        mockUserId,
        new SymmetricCryptoKey(new Uint8Array(64) as CsprngArray) as UserKey,
        UnlockMethod.SharedUnlock,
      );

      expect(emissions).toEqual([
        { userId: mockUserId, method: UnlockMethod.Pin },
        { userId: mockUserId, method: UnlockMethod.SharedUnlock },
      ]);
    });

    it("runs the registered actions for an unlock performed elsewhere", async () => {
      const userKey = new SymmetricCryptoKey(new Uint8Array(64) as CsprngArray) as UserKey;
      const action = jest.fn().mockResolvedValue(undefined);
      service.registerOnUnlockAction(action);

      await service.runOnUnlockActions(mockUserId, userKey, UnlockMethod.Pin);

      expect(action).toHaveBeenCalledWith(mockUserId, userKey, UnlockMethod.Pin);
      expect(mockCrypto.initialize_user_crypto).not.toHaveBeenCalled();
    });
  });

  describe("unlockWithAutoUnlockKey", () => {
    const mockAutoUnlockKey = new SymmetricCryptoKey(new Uint8Array(64) as CsprngArray) as UserKey;

    it("does nothing when the userId is null", async () => {
      const result = await service.unlockWithAutoUnlockKey(null as unknown as UserId);

      expect(result).toBe(false);
      expect(autoUnlockService.getAutoUnlockKey).not.toHaveBeenCalled();
      expect(mockCrypto.initialize_user_crypto).not.toHaveBeenCalled();
    });

    it("does nothing when no never-lock key is stored", async () => {
      autoUnlockService.getAutoUnlockKey.mockResolvedValue(null);

      const result = await service.unlockWithAutoUnlockKey(mockUserId);

      expect(result).toBe(false);
      expect(autoUnlockService.getAutoUnlockKey).toHaveBeenCalledWith(mockUserId);
      expect(mockCrypto.initialize_user_crypto).not.toHaveBeenCalled();
    });

    it("unlocks with the stored never-lock key", async () => {
      autoUnlockService.getAutoUnlockKey.mockResolvedValue(mockAutoUnlockKey);

      const result = await service.unlockWithAutoUnlockKey(mockUserId);

      expect(result).toBe(true);
      expect(mockCrypto.initialize_user_crypto).toHaveBeenCalledWith(
        expect.objectContaining({
          method: { decryptedKey: { decrypted_user_key: mockAutoUnlockKey.toSdk() } },
        }),
      );
    });
  });
});
