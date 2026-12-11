import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { mockAccountInfoWith } from "@bitwarden/common/spec";
import { emptyGuid, OrganizationId } from "@bitwarden/common/types/guid";
import { OrgKey, UserKey } from "@bitwarden/common/types/key";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { KeyService } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import { EncryptService, KdfType, KeyGenerationService } from "@bitwarden/legacy-crypto";
import { UserId } from "@bitwarden/user-core";

import { ImportResultErrorKey } from "../../models/import-upgrade-result";
import { BitwardenJsonImporter } from "../bitwarden/bitwarden-json-importer";
import { emptyAccountEncrypted } from "../spec-data/bitwarden-json/account-encrypted.json";
import {
  emptyUnencryptedExport,
  unencryptedExportWithCipherKey,
} from "../spec-data/bitwarden-json/unencrypted.json";

import { UpgradeBitwardenEncryptedJsonImporter } from "./upgrade-bitwarden-encrypted-json-importer";
import { UpgradeBitwardenPasswordProtectedImporter } from "./upgrade-bitwarden-password-protected-importer";

describe("UpgradeBitwardenPasswordProtectedImporter", () => {
  let importer: UpgradeBitwardenPasswordProtectedImporter;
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

    importer = new UpgradeBitwardenPasswordProtectedImporter(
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
  });

  describe("Account encrypted", () => {
    beforeAll(() => {
      jest.spyOn(UpgradeBitwardenEncryptedJsonImporter.prototype, "parse");
    });

    beforeEach(() => {
      accountService.activeAccount$ = of({
        id: emptyGuid as UserId,
        ...mockAccountInfoWith({
          email: "test@example.com",
          name: "Test User",
        }),
      });
      importer = new UpgradeBitwardenPasswordProtectedImporter(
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

    it("Should call UpgradeBitwardenEncryptedJsonImporter", async () => {
      expect((await importer.parse(emptyAccountEncrypted)).success).toEqual(false);
      expect(UpgradeBitwardenEncryptedJsonImporter.prototype.parse).toHaveBeenCalledWith(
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

    it("returns invalidFilePassword errorMessage if decryptString throws", async () => {
      encryptService.decryptString.mockImplementation(() => {
        throw new Error("SDK error");
      });
      i18nService.t.mockReturnValue("invalidFilePassword");

      const result = await importer.parse(JSON.stringify(jDoc));

      expect(result.success).toBe(false);
      expect(result.errorMessage).toBe("invalidFilePassword");
      expect(result).toMatchObject({ errorKey: ImportResultErrorKey.InvalidFilePassword });
    });
  });
});
