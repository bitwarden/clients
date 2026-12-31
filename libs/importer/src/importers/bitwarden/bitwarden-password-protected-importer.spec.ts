import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { mockAccountInfoWith } from "@bitwarden/common/spec";
import { emptyGuid, OrganizationId } from "@bitwarden/common/types/guid";
import { OrgKey, UserKey } from "@bitwarden/common/types/key";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { CipherType } from "@bitwarden/common/vault/enums";
import { KeyService } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import { EncryptService, KdfType, KeyGenerationService } from "@bitwarden/legacy-crypto";
import { UserId } from "@bitwarden/user-core";

import { ImportRecordError, ImportRecordErrorReason } from "../../models/import-record-error";
import { emptyAccountEncrypted } from "../spec-data/bitwarden-json/account-encrypted.json";
import {
  emptyUnencryptedExport,
  unencryptedExportWithCipherKey,
  unencryptedExportWithHTTPAuthentication,
  unencryptedExportWithSshKey,
} from "../spec-data/bitwarden-json/unencrypted.json";
import {
  EcdsaP256PrivateKey,
  Ed25519PrivateKey,
  Ed25519PublicKey,
} from "../spec-data/ssh-key-test-data";

import { BitwardenEncryptedJsonImporter } from "./bitwarden-encrypted-json-importer";
import { BitwardenJsonImporter } from "./bitwarden-json-importer";
import { BitwardenPasswordProtectedImporter } from "./bitwarden-password-protected-importer";

describe("BitwardenPasswordProtectedImporter", () => {
  let importer: BitwardenPasswordProtectedImporter;
  let keyService: MockProxy<KeyService>;
  let encryptService: MockProxy<EncryptService>;
  let i18nService: MockProxy<I18nService>;
  let cipherService: MockProxy<CipherService>;
  let keyGenerationService: MockProxy<KeyGenerationService>;
  let accountService: MockProxy<AccountService>;
  let configService: MockProxy<ConfigService>;
  const password = Utils.newGuid();
  const promptForPassword_callback = async () => {
    return password;
  };

  beforeEach(() => {
    keyService = mock<KeyService>();
    encryptService = mock<EncryptService>();
    i18nService = mock<I18nService>();
    cipherService = mock<CipherService>();
    keyGenerationService = mock<KeyGenerationService>();
    accountService = mock<AccountService>();
    configService = mock<ConfigService>();
    configService.getFeatureFlag.mockResolvedValue(false);

    accountService.activeAccount$ = of({
      id: emptyGuid as UserId,
      ...mockAccountInfoWith({
        email: "test@example.com",
        name: "Test User",
      }),
    });

    const mockOrgId = emptyGuid as OrganizationId;
    /*
      The key values below are never read, empty objects are cast as types for compilation type checking only.
      Tests specific to key contents are in key-service.spec.ts
    */
    const mockOrgKey = {} as OrgKey;
    const mockUserKey = {} as UserKey;

    keyService.orgKeys$.mockImplementation(() =>
      of({ [mockOrgId]: mockOrgKey } as Record<OrganizationId, OrgKey>),
    );
    keyService.userKey$.mockImplementation(() => of(mockUserKey));

    /*
      Crypto isn’t under test here; keys are just placeholders.
      Decryption methods are stubbed to always return empty CipherView or string allowing OK import flow.
    */
    cipherService.decrypt.mockResolvedValue({} as any);
    encryptService.decryptString.mockResolvedValue("ok");

    importer = new BitwardenPasswordProtectedImporter(
      keyService,
      encryptService,
      i18nService,
      cipherService,
      keyGenerationService,
      accountService,
      promptForPassword_callback,
      configService,
      mock<LogService>(),
    );
  });

  describe("Unencrypted", () => {
    beforeAll(() => {
      jest.spyOn(BitwardenJsonImporter.prototype, "parse");
    });

    it("Should call BitwardenJsonImporter", async () => {
      expect((await importer.parse(emptyUnencryptedExport)).success).toEqual(true);
      expect(BitwardenJsonImporter.prototype.parse).toHaveBeenCalledWith(emptyUnencryptedExport);
    });

    it("drops the per-cipher key so key-bearing exports import successfully", async () => {
      const result = await importer.parse(unencryptedExportWithCipherKey);

      expect(result.success).toEqual(true);
      expect(result.ciphers).toHaveLength(1);
      expect(result.ciphers[0].key).toBeNull();
    });

    it("keeps each login's HTTP authentication setting", async () => {
      const result = await importer.parse(unencryptedExportWithHTTPAuthentication);

      expect(result.success).toEqual(true);
      expect(result.ciphers.map((cipher) => cipher.login.httpAuthenticationEnabled)).toEqual([
        true,
        false,
        undefined,
      ]);
    });

    it("stores each SSH key as the SDK re-encodes it", async () => {
      const result = await importer.parse(unencryptedExportWithSshKey(Ed25519PrivateKey));

      expect(result.ciphers[0].type).toEqual(CipherType.SshKey);
      expect(result.ciphers[0].sshKey.publicKey).toEqual(Ed25519PublicKey);
      expect(result.ciphers[0].sshKey.keyFingerprint).toMatch(/^SHA256:/);
    });

    it("imports an ECDSA key while the SSHecdsa flag is on", async () => {
      configService.getFeatureFlag.mockImplementation(
        async (flag: FeatureFlag) => flag === FeatureFlag.SSHecdsa,
      );

      const result = await importer.parse(unencryptedExportWithSshKey(EcdsaP256PrivateKey));

      expect(result.ciphers[0].sshKey.publicKey).toMatch(/^ecdsa-sha2-nistp256 /);
    });

    it.each([
      [
        "an ECDSA key while the SSHecdsa flag is off",
        EcdsaP256PrivateKey,
        ImportRecordErrorReason.UnsupportedType,
      ],
      ["an unparseable key", "not a key", ImportRecordErrorReason.SshKeyParseFailed],
    ])("skips %s and reports it", async (_, privateKey, reason) => {
      const result = await importer.parse(unencryptedExportWithSshKey(privateKey));

      expect(result.success).toEqual(true);
      expect(result.ciphers.map((c) => c.name)).toEqual(["login"]);
      expect(result.folderRelationships).toEqual([[0, 0]]);
      expect(result.errors).toEqual([new ImportRecordError("ssh-key-id", reason)]);
    });
  });

  describe("Account encrypted", () => {
    beforeAll(() => {
      jest.spyOn(BitwardenEncryptedJsonImporter.prototype, "parse");
    });

    beforeEach(() => {
      accountService.activeAccount$ = of({
        id: emptyGuid as UserId,
        ...mockAccountInfoWith({
          email: "test@example.com",
          name: "Test User",
        }),
      });
      importer = new BitwardenPasswordProtectedImporter(
        keyService,
        encryptService,
        i18nService,
        cipherService,
        keyGenerationService,
        accountService,
        promptForPassword_callback,
        configService,
        mock<LogService>(),
      );
    });

    it("Should call BitwardenEncryptedJsonImporter", async () => {
      expect((await importer.parse(emptyAccountEncrypted)).success).toEqual(false);
      expect(BitwardenEncryptedJsonImporter.prototype.parse).toHaveBeenCalledWith(
        emptyAccountEncrypted,
      );
    });
  });

  describe("Password protected", () => {
    let jDoc: {
      encrypted?: boolean;
      passwordProtected?: boolean;
      salt?: string;
      kdfIterations?: any;
      kdfMemory?: any;
      kdfParallelism?: any;
      kdfType?: any;
      encKeyValidation_DO_NOT_EDIT?: string;
      data?: string;
    };

    beforeEach(() => {
      jDoc = {
        encrypted: true,
        passwordProtected: true,
        salt: "c2FsdA==",
        kdfIterations: 100000,
        kdfType: KdfType.PBKDF2_SHA256,
        encKeyValidation_DO_NOT_EDIT: Utils.newGuid(),
        data: Utils.newGuid(),
      };
    });

    it("succeeds with default jdoc", async () => {
      encryptService.decryptString.mockReturnValue(Promise.resolve(emptyUnencryptedExport));

      expect((await importer.parse(JSON.stringify(jDoc))).success).toEqual(true);
    });

    it("fails if salt === null", async () => {
      jDoc.salt = null;
      expect((await importer.parse(JSON.stringify(jDoc))).success).toEqual(false);
    });

    it("fails if kdfIterations === null", async () => {
      jDoc.kdfIterations = null;
      expect((await importer.parse(JSON.stringify(jDoc))).success).toEqual(false);
    });

    it("fails if kdfIterations is not a number", async () => {
      jDoc.kdfIterations = "not a number";
      expect((await importer.parse(JSON.stringify(jDoc))).success).toEqual(false);
    });

    it("fails if kdfType === null", async () => {
      jDoc.kdfType = null;
      expect((await importer.parse(JSON.stringify(jDoc))).success).toEqual(false);
    });

    it("fails if kdfType is not a string", async () => {
      jDoc.kdfType = "not a valid kdf type";
      expect((await importer.parse(JSON.stringify(jDoc))).success).toEqual(false);
    });

    it("fails if kdfType is not a known kdfType", async () => {
      jDoc.kdfType = -1;
      expect((await importer.parse(JSON.stringify(jDoc))).success).toEqual(false);
    });

    it("fails if encKeyValidation_DO_NOT_EDIT === null", async () => {
      jDoc.encKeyValidation_DO_NOT_EDIT = null;
      expect((await importer.parse(JSON.stringify(jDoc))).success).toEqual(false);
    });

    it("fails if data === null", async () => {
      jDoc.data = null;
      expect((await importer.parse(JSON.stringify(jDoc))).success).toEqual(false);
    });

    describe("KDF parameter bounds", () => {
      beforeEach(() => {
        i18nService.t.mockImplementation((key) => key);
      });

      it("succeeds with in-range Argon2id parameters", async () => {
        encryptService.decryptString.mockResolvedValue(emptyUnencryptedExport);
        jDoc.kdfType = KdfType.Argon2id;
        jDoc.kdfIterations = 3;
        jDoc.kdfMemory = 64;
        jDoc.kdfParallelism = 4;

        expect((await importer.parse(JSON.stringify(jDoc))).success).toEqual(true);
      });

      it("fails without deriving a key when kdfMemory is out of bounds", async () => {
        jDoc.kdfType = KdfType.Argon2id;
        jDoc.kdfIterations = 3;
        jDoc.kdfMemory = 999999;
        jDoc.kdfParallelism = 4;

        const result = await importer.parse(JSON.stringify(jDoc));

        expect(result.success).toBe(false);
        expect(result.errorMessage).toBe("importUnsupportedKdfSettings");
        expect(keyGenerationService.deriveVaultExportKey).not.toHaveBeenCalled();
      });

      it("fails without prompting for a password when kdfMemory is out of bounds", async () => {
        const promptForPassword = jest.fn(async () => password);
        importer = new BitwardenPasswordProtectedImporter(
          keyService,
          encryptService,
          i18nService,
          cipherService,
          keyGenerationService,
          accountService,
          promptForPassword,
          configService,
          mock<LogService>(),
        );
        jDoc.kdfType = KdfType.Argon2id;
        jDoc.kdfIterations = 3;
        jDoc.kdfMemory = 999999;
        jDoc.kdfParallelism = 4;

        expect((await importer.parse(JSON.stringify(jDoc))).success).toBe(false);
        expect(promptForPassword).not.toHaveBeenCalled();
      });

      it("fails when Argon2id parameters are missing entirely", async () => {
        jDoc.kdfType = KdfType.Argon2id;

        const result = await importer.parse(JSON.stringify(jDoc));

        expect(result.success).toBe(false);
        expect(result.errorMessage).toBe("importUnsupportedKdfSettings");
        expect(keyGenerationService.deriveVaultExportKey).not.toHaveBeenCalled();
      });

      it("fails without deriving a key when PBKDF2 iterations are out of bounds", async () => {
        jDoc.kdfIterations = 999999999;

        const result = await importer.parse(JSON.stringify(jDoc));

        expect(result.success).toBe(false);
        expect(result.errorMessage).toBe("importUnsupportedKdfSettings");
        expect(keyGenerationService.deriveVaultExportKey).not.toHaveBeenCalled();
      });
    });

    it("returns invalidFilePassword errorMessage if decryptString throws", async () => {
      encryptService.decryptString.mockImplementation(() => {
        throw new Error("SDK error");
      });
      i18nService.t.mockReturnValue("invalidFilePassword");

      const result = await importer.parse(JSON.stringify(jDoc));

      expect(result.success).toBe(false);
      expect(result.errorMessage).toBe("invalidFilePassword");
    });
  });
});
