import { mock } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import type { MasterPasswordSalt } from "@bitwarden/common/key-management/master-password/types/master-password.types";
import { SdkLoadService } from "@bitwarden/common/platform/abstractions/sdk/sdk-load.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import {
  makeEncString,
  makeSymmetricCryptoKey,
  FakeAccountService,
  mockAccountServiceWith,
} from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import {
  UserKey,
  MasterKey,
  UserPublicKey,
  OrgKey,
  ProviderKey,
} from "@bitwarden/common/types/key";
import type { KdfConfigService, KeyService } from "@bitwarden/key-management";
import { LogService } from "@bitwarden/logging";
import {
  Fingerprint,
  PublicKeyEncryptionAlgorithm,
  PureCrypto,
  UnsignedSharedKeyNamespace,
} from "@bitwarden/sdk-internal";

import { CryptoFunctionService } from "../abstractions/crypto-function.service";
import { EncryptService } from "../abstractions/encrypt.service";
import { KeyGenerationService } from "../abstractions/key-generation.service";
import { EncString } from "../models/enc-string";
import { KdfConfig } from "../models/kdf-config";
import { SymmetricCryptoKey } from "../models/symmetric-crypto-key";

import { DefaultLegacyCompatKeyService } from "./legacy-compat-key.service";

describe("legacyCompatKeyService", () => {
  let legacyCompatKeyService: DefaultLegacyCompatKeyService;

  const keyGenerationService = mock<KeyGenerationService>();
  const cryptoFunctionService = mock<CryptoFunctionService>();
  const encryptService = mock<EncryptService>();
  const logService = mock<LogService>();
  const kdfConfigService = mock<KdfConfigService>();
  const keyService = mock<KeyService>();

  const mockUserId = Utils.newGuid() as UserId;
  let accountService: FakeAccountService;

  beforeEach(() => {
    accountService = mockAccountServiceWith(mockUserId);

    Object.defineProperty(SdkLoadService, "Ready", {
      value: Promise.resolve(),
      configurable: true,
    });

    legacyCompatKeyService = new DefaultLegacyCompatKeyService(
      keyGenerationService,
      cryptoFunctionService,
      encryptService,
      logService,
      accountService,
      kdfConfigService,
      keyService,
    );
  });

  afterEach(() => {
    jest.resetAllMocks();
  });

  it("instantiates", () => {
    expect(legacyCompatKeyService).not.toBeFalsy();
  });

  describe("makeUserKey", () => {
    test.each([null as unknown as MasterKey, undefined as unknown as MasterKey])(
      "throws when the provided masterKey is %s",
      async (masterKey) => {
        await expect(legacyCompatKeyService.makeUserKey(masterKey)).rejects.toThrow(
          "MasterKey is required",
        );
      },
    );

    it("encrypts the user key with the master key", async () => {
      const mockUserKey = makeSymmetricCryptoKey<UserKey>(64);
      const mockEncryptedUserKey = makeEncString("encryptedUserKey");

      jest.spyOn(PureCrypto, "make_aes256_cbc_hmac_key").mockReturnValue({} as any);
      jest.spyOn(SymmetricCryptoKey, "fromSdk").mockReturnValue(mockUserKey);
      encryptService.wrapSymmetricKey.mockResolvedValue(mockEncryptedUserKey);
      const stretchedMasterKey = new SymmetricCryptoKey(new Uint8Array(64));
      keyGenerationService.stretchKey.mockResolvedValue(stretchedMasterKey);

      const result = await legacyCompatKeyService.makeUserKey(
        makeSymmetricCryptoKey<MasterKey>(32),
      );

      expect(encryptService.wrapSymmetricKey).toHaveBeenCalledWith(mockUserKey, stretchedMasterKey);
      expect(PureCrypto.make_aes256_cbc_hmac_key).toHaveBeenCalled();
      expect(result[0]).toBe(mockUserKey);
      expect(result[1]).toBe(mockEncryptedUserKey);
    });
  });

  describe("deriveMasterKeyForUser", () => {
    test.each([null as unknown as UserId, undefined as unknown as UserId])(
      "throws when the provided userId is %s",
      async (userId) => {
        await expect(
          legacyCompatKeyService.deriveMasterKeyForUser("password", userId),
        ).rejects.toThrow("User ID is required.");
      },
    );

    it("throws an error if user's email is not available", async () => {
      accountService.accounts$ = of({});

      await expect(
        legacyCompatKeyService.deriveMasterKeyForUser("password", mockUserId),
      ).rejects.toThrow("No email found for user " + mockUserId);
      expect(kdfConfigService.getKdfConfig$).not.toHaveBeenCalled();
    });

    it("throws an error if no kdf config is found", async () => {
      kdfConfigService.getKdfConfig$.mockReturnValue(of(null));

      await expect(
        legacyCompatKeyService.deriveMasterKeyForUser("password", mockUserId),
      ).rejects.toThrow("No kdf found for user");
    });

    it("derives the master key from the password", async () => {
      keyGenerationService.deriveKeyFromPassword.mockReturnValue("mockMasterKey" as any);
      kdfConfigService.getKdfConfig$.mockReturnValue(of("mockKdfConfig" as any));

      const result = await legacyCompatKeyService.deriveMasterKeyForUser("password", mockUserId);

      expect(kdfConfigService.getKdfConfig$).toHaveBeenCalledWith(mockUserId);
      expect(keyGenerationService.deriveKeyFromPassword).toHaveBeenCalledWith(
        "password",
        "email",
        "mockKdfConfig",
      );
      expect(result).toEqual("mockMasterKey");
    });
  });

  describe("makeMasterKey", () => {
    const password = "testPassword";
    let salt = "test@example.com" as MasterPasswordSalt;
    const masterKey = makeSymmetricCryptoKey(32) as MasterKey;
    const kdfConfig = mock<KdfConfig>();

    it("derives a master key from password and salt", async () => {
      keyGenerationService.deriveKeyFromPassword.mockResolvedValue(masterKey);

      const result = await legacyCompatKeyService.makeMasterKey(password, salt, kdfConfig);

      expect(result).toEqual(masterKey);
    });

    it("trims and lowercases the salt for key generation call", async () => {
      keyGenerationService.deriveKeyFromPassword.mockResolvedValue(masterKey);
      salt = "TEST@EXAMPLE.COM" as MasterPasswordSalt;

      await legacyCompatKeyService.makeMasterKey(password, salt, kdfConfig);

      expect(keyGenerationService.deriveKeyFromPassword).toHaveBeenCalledWith(
        password,
        salt.trim().toLowerCase(),
        kdfConfig,
      );
    });

    it("should log the time taken to derive the master key", async () => {
      keyGenerationService.deriveKeyFromPassword.mockResolvedValue(masterKey);
      jest.spyOn(Date.prototype, "getTime").mockReturnValueOnce(1000).mockReturnValueOnce(1500);

      await legacyCompatKeyService.makeMasterKey(password, salt, kdfConfig);

      expect(logService.info).toHaveBeenCalledWith(
        "[LegacyCompatKeyService] Deriving master key took 500ms",
      );
    });
  });

  describe("hashMasterKey", () => {
    const password = "testPassword";
    const masterKey = makeSymmetricCryptoKey(32) as MasterKey;

    test.each([null as unknown as string, undefined as unknown as string])(
      "throws when the provided password is %s",
      async (password) => {
        await expect(legacyCompatKeyService.hashMasterKey(password, masterKey)).rejects.toThrow(
          "password is required.",
        );
      },
    );

    test.each([null as unknown as MasterKey, undefined as unknown as MasterKey])(
      "throws when the provided key is %s",
      async (key) => {
        await expect(legacyCompatKeyService.hashMasterKey("password", key)).rejects.toThrow(
          "key is required.",
        );
      },
    );

    it("hashes master key with default iterations when no hashPurpose is provided", async () => {
      const mockReturnedHashB64 = "bXlfaGFzaA==";
      cryptoFunctionService.pbkdf2.mockResolvedValue(Utils.fromB64ToArray(mockReturnedHashB64));

      const result = await legacyCompatKeyService.hashMasterKey(password, masterKey);

      expect(cryptoFunctionService.pbkdf2).toHaveBeenCalledWith(
        masterKey.inner().encryptionKey,
        password,
        "sha256",
        1,
      );
      expect(result).toBe(mockReturnedHashB64);
    });
  });

  describe("makeOrgKey", () => {
    const mockUserPublicKey = new Uint8Array(64) as UserPublicKey;
    const shareKey = new SymmetricCryptoKey(new Uint8Array(64));
    const mockEncapsulatedKey = new EncString("mockEncapsulatedKey");

    beforeEach(() => {
      keyService.userPublicKey$.mockReturnValue(new BehaviorSubject(mockUserPublicKey));
      jest.spyOn(PureCrypto, "make_aes256_cbc_hmac_key").mockReturnValue({} as any);
      jest.spyOn(SymmetricCryptoKey, "fromSdk").mockReturnValue(shareKey);
      encryptService.encapsulateKeyUnsigned.mockResolvedValue(mockEncapsulatedKey);
    });

    it("creates a new OrgKey and encapsulates it with the user's public key", async () => {
      const result = await legacyCompatKeyService.makeOrgKey<OrgKey>(
        mockUserId,
        UnsignedSharedKeyNamespace.OrganizationKey,
      );

      expect(result).toEqual([mockEncapsulatedKey, shareKey as OrgKey]);
      expect(keyService.userPublicKey$).toHaveBeenCalledWith(mockUserId);
      expect(PureCrypto.make_aes256_cbc_hmac_key).toHaveBeenCalled();
      expect(encryptService.encapsulateKeyUnsigned).toHaveBeenCalledWith(
        shareKey,
        mockUserPublicKey,
        UnsignedSharedKeyNamespace.OrganizationKey,
      );
    });

    it("creates a new ProviderKey and encapsulates it with the user's public key", async () => {
      const result = await legacyCompatKeyService.makeOrgKey<ProviderKey>(
        mockUserId,
        UnsignedSharedKeyNamespace.ProviderKey,
      );

      expect(result).toEqual([mockEncapsulatedKey, shareKey as ProviderKey]);
      expect(keyService.userPublicKey$).toHaveBeenCalledWith(mockUserId);
      expect(PureCrypto.make_aes256_cbc_hmac_key).toHaveBeenCalled();
      expect(encryptService.encapsulateKeyUnsigned).toHaveBeenCalledWith(
        shareKey,
        mockUserPublicKey,
        UnsignedSharedKeyNamespace.ProviderKey,
      );
    });

    test.each([null as unknown as UserId, undefined as unknown as UserId])(
      "throws when the provided userId is %s",
      async (userId) => {
        await expect(
          legacyCompatKeyService.makeOrgKey(userId, UnsignedSharedKeyNamespace.OrganizationKey),
        ).rejects.toThrow("UserId is required");

        expect(keyService.userPublicKey$).not.toHaveBeenCalled();
        expect(PureCrypto.make_aes256_cbc_hmac_key).not.toHaveBeenCalled();
        expect(encryptService.encapsulateKeyUnsigned).not.toHaveBeenCalled();
      },
    );

    it("throws if the user's public key is not found", async () => {
      keyService.userPublicKey$.mockReturnValue(new BehaviorSubject(null));

      await expect(
        legacyCompatKeyService.makeOrgKey(mockUserId, UnsignedSharedKeyNamespace.OrganizationKey),
      ).rejects.toThrow("No public key found for user " + mockUserId);

      expect(PureCrypto.make_aes256_cbc_hmac_key).not.toHaveBeenCalled();
      expect(encryptService.encapsulateKeyUnsigned).not.toHaveBeenCalled();
    });
  });

  describe("getFingerprint", () => {
    const fingerprintMaterial = "test@example.com";
    const publicKey = new Uint8Array(256);

    test.each([null as unknown as Uint8Array, undefined as unknown as Uint8Array])(
      "throws when publicKey is %s",
      async (publicKey) => {
        jest.spyOn(PureCrypto, "calculate_fingerprint");

        await expect(
          legacyCompatKeyService.getFingerprint(fingerprintMaterial, publicKey),
        ).rejects.toThrow("Public key is required to generate a fingerprint.");
        expect(PureCrypto.calculate_fingerprint).not.toHaveBeenCalled();
      },
    );

    it("splits the SDK fingerprint into words", async () => {
      jest
        .spyOn(PureCrypto, "calculate_fingerprint")
        .mockReturnValue("predefine-hunting-pastime-enrich-unhearing" as Fingerprint);

      const result = await legacyCompatKeyService.getFingerprint(fingerprintMaterial, publicKey);

      expect(result).toEqual(["predefine", "hunting", "pastime", "enrich", "unhearing"]);
      expect(PureCrypto.calculate_fingerprint).toHaveBeenCalledWith(fingerprintMaterial, publicKey);
    });

    it("derives the phrase of the previous TypeScript implementation", async () => {
      // RSA-2048 SPKI key; expected phrase computed with the removed TypeScript algorithm.
      const rsaPublicKey = Utils.fromB64ToArray(
        "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA2YF/zkdZwf0CwbJ1XF2KNJebbdHccvDQx7fqD7swlrBTgp8KZL1i1ztFWDzzq/3nwCJ2QiSpaxy2xtS8hmUnnfFUfSGwrON1z+Hf9e1TDWEb10qc7Std0dcpAowZDzK7rFAdWnIoslTEcuUDBBNUWYoHD8fwsE95PpBaA1/UJrNRZH6PxYzMKIQuhEr+xRlb/2W1+qS54sSPrHqyAHHDTFLNil1KBpj9v63qn+8ANlGBjgSsFpXGynTYghlgbTOod9ss+FFeBA6tb7y0RHXSr//pDVUluuxvhgHauYtA1p1vtLHrjQji+tWQxharh1Vbe0cmYQy/3n4T4c+bFVuwnwIDAQAB",
      );
      jest.spyOn(PureCrypto, "calculate_fingerprint").mockRestore();

      const result = await legacyCompatKeyService.getFingerprint(fingerprintMaterial, rsaPublicKey);

      expect(result).toEqual(["probiotic", "dullness", "igloo", "juggle", "glitch"]);
    });
  });

  describe("encryptUserKeyWithMasterKey", () => {
    const mockMasterKey = makeSymmetricCryptoKey<MasterKey>(32);
    const mockUserKey = makeSymmetricCryptoKey<UserKey>(64);

    test.each([null as unknown as MasterKey, undefined as unknown as MasterKey])(
      "throws when the provided master key is %s",
      async (key) => {
        await expect(
          legacyCompatKeyService.encryptUserKeyWithMasterKey(key, mockUserKey),
        ).rejects.toThrow("masterKey is required.");
      },
    );

    test.each([null as unknown as UserKey, undefined as unknown as UserKey])(
      "throws when the provided userKey key is %s",
      async (key) => {
        await expect(
          legacyCompatKeyService.encryptUserKeyWithMasterKey(mockMasterKey, key),
        ).rejects.toThrow("userKey is required.");
      },
    );

    it("throws with invalid master key size", async () => {
      const invalidMasterKey = new SymmetricCryptoKey(new Uint8Array(78)) as MasterKey;

      await expect(
        legacyCompatKeyService.encryptUserKeyWithMasterKey(invalidMasterKey, mockUserKey),
      ).rejects.toThrow("Invalid key size.");
    });

    it("encrypts the user key with the master key", async () => {
      const mockEncryptedUserKey = makeEncString("encryptedUserKey");

      encryptService.wrapSymmetricKey.mockResolvedValue(mockEncryptedUserKey);
      const stretchedMasterKey = new SymmetricCryptoKey(new Uint8Array(64));
      keyGenerationService.stretchKey.mockResolvedValue(stretchedMasterKey);

      const result = await legacyCompatKeyService.encryptUserKeyWithMasterKey(
        mockMasterKey,
        mockUserKey,
      );

      expect(encryptService.wrapSymmetricKey).toHaveBeenCalledWith(mockUserKey, stretchedMasterKey);
      expect(result[0]).toBe(mockUserKey);
      expect(result[1]).toBe(mockEncryptedUserKey);
    });
  });

  describe("makeKeyPair", () => {
    test.each([null as unknown as SymmetricCryptoKey, undefined as unknown as SymmetricCryptoKey])(
      "throws when the provided key is %s",
      async (key) => {
        await expect(legacyCompatKeyService.makeKeyPair(key)).rejects.toThrow(
          "'key' is a required parameter and must be non-null.",
        );
      },
    );

    it("generates a key pair and returns public key and encrypted private key", async () => {
      const mockKey = new SymmetricCryptoKey(new Uint8Array(64));
      const mockDecapsulationKey = new Uint8Array(256);
      const mockEncapsulationKey = new Uint8Array(256);
      const mockPublicKeyB64 = "mockPublicKeyB64";
      const mockPrivateKeyEncString = makeEncString("encryptedPrivateKey");

      jest
        .spyOn(PureCrypto, "make_public_key_encryption_private_key")
        .mockReturnValue(mockDecapsulationKey);
      jest
        .spyOn(PureCrypto, "derive_public_key_encryption_public_key")
        .mockReturnValue(mockEncapsulationKey);
      jest.spyOn(Utils, "fromBufferToB64").mockReturnValue(mockPublicKeyB64);
      encryptService.wrapDecapsulationKey.mockResolvedValue(mockPrivateKeyEncString);

      const [publicKey, privateKey] = await legacyCompatKeyService.makeKeyPair(mockKey);

      expect(PureCrypto.make_public_key_encryption_private_key).toHaveBeenCalledWith(
        PublicKeyEncryptionAlgorithm.RsaOaepSha1,
      );
      expect(PureCrypto.derive_public_key_encryption_public_key).toHaveBeenCalledWith(
        mockDecapsulationKey,
      );
      expect(Utils.fromBufferToB64).toHaveBeenCalledWith(mockEncapsulationKey);
      expect(encryptService.wrapDecapsulationKey).toHaveBeenCalledWith(
        mockDecapsulationKey,
        mockKey,
      );
      expect(publicKey).toBe(mockPublicKeyB64);
      expect(privateKey).toBe(mockPrivateKeyEncString);
    });
  });
});
