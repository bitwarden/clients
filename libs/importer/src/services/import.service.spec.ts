// Polyfill Symbol.dispose for explicit resource management (used by the SDK client `using`)
if (!(Symbol as any).dispose) {
  (Symbol as any).dispose = Symbol("Symbol.dispose");
}

import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

// This import has been flagged as unallowed for this class. It may be involved in a circular dependency loop.
// eslint-disable-next-line no-restricted-imports
import { CollectionService } from "@bitwarden/admin-console/common";
import {
  CollectionView,
  CollectionTypes,
} from "@bitwarden/common/admin-console/models/collections";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { SdkService } from "@bitwarden/common/platform/abstractions/sdk/sdk.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { CollectionId, OrganizationId, UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { FolderService } from "@bitwarden/common/vault/abstractions/folder/folder.service.abstraction";
import { CipherType } from "@bitwarden/common/vault/enums";
import { Folder } from "@bitwarden/common/vault/models/domain/folder";
import { FolderWithOptionalIdRequest } from "@bitwarden/common/vault/models/request/folder-with-optional-id.request";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { FolderView } from "@bitwarden/common/vault/models/view/folder.view";
import { SshKeyView } from "@bitwarden/common/vault/models/view/ssh-key.view";
import { RestrictedItemTypesService } from "@bitwarden/common/vault/services/restricted-item-types.service";
import { KeyService } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import { EncryptService, EncString, KeyGenerationService } from "@bitwarden/legacy-crypto";
import * as sdkInternal from "@bitwarden/sdk-internal";

import { BitwardenPasswordProtectedImporter } from "../importers";
import { Importer } from "../importers/importer";
import { ImportType } from "../models/import-options";
import { ImportRecordError, ImportRecordErrorReason } from "../models/import-record-error";
import { ImportResult } from "../models/import-result";
import {
  buildSdkImporterRegistry,
  OnePasswordImportRequest,
  OnePasswordImportSummary,
  OnePasswordSsoImportRequest,
  SdkImportCredentials,
} from "../sdk";
import { toSdkCollectionType } from "../sdk/sdk-collection-type";

import { ImportApiServiceAbstraction } from "./import-api.service.abstraction";
import { ImportService } from "./import.service";

jest.mock("@bitwarden/sdk-internal", () => ({
  ...jest.requireActual("@bitwarden/sdk-internal"),
  import_ssh_key: jest.fn(),
}));

describe("ImportService", () => {
  let importService: ImportService;
  let cipherService: MockProxy<CipherService>;
  let folderService: MockProxy<FolderService>;
  let importApiService: MockProxy<ImportApiServiceAbstraction>;
  let i18nService: MockProxy<I18nService>;
  let collectionService: MockProxy<CollectionService>;
  let keyService: MockProxy<KeyService>;
  let encryptService: MockProxy<EncryptService>;
  let keyGenerationService: MockProxy<KeyGenerationService>;
  let accountService: MockProxy<AccountService>;
  let restrictedItemTypesService: MockProxy<RestrictedItemTypesService>;
  let configService: MockProxy<ConfigService>;
  let sdkService: MockProxy<SdkService>;
  let logService: MockProxy<LogService>;

  beforeEach(() => {
    cipherService = mock<CipherService>();
    folderService = mock<FolderService>();
    importApiService = mock<ImportApiServiceAbstraction>();
    i18nService = mock<I18nService>();
    collectionService = mock<CollectionService>();
    keyService = mock<KeyService>();
    encryptService = mock<EncryptService>();
    keyGenerationService = mock<KeyGenerationService>();
    accountService = mock<AccountService>();
    restrictedItemTypesService = mock<RestrictedItemTypesService>();
    configService = mock<ConfigService>();
    sdkService = mock<SdkService>();
    logService = mock<LogService>();

    importService = new ImportService(
      cipherService,
      folderService,
      importApiService,
      i18nService,
      collectionService,
      keyService,
      encryptService,
      keyGenerationService,
      accountService,
      restrictedItemTypesService,
      configService,
      sdkService,
      logService,
    );

    // Feature flags are only used by certain specific importers, not the base
    // import service, so we can disable them all for the purpose of these tests.
    configService.getFeatureFlag.mockResolvedValue(false);
  });

  describe("importOptions data integrity", () => {
    it("agrees with the SDK registry on which formats are SDK-backed", () => {
      const registry = buildSdkImporterRegistry();
      for (const option of importService.importOptions) {
        expect(registry.has(option.id as ImportType)).toBe(option.sdk != null);
      }
    });

    it("keeps pasteFormats a subset of acceptedFileTypes for every format", () => {
      for (const option of importService.importOptions) {
        for (const pasteFormat of option.pasteFormats) {
          expect(option.acceptedFileTypes).toContain(pasteFormat);
        }
      }
    });

    it("pairs instructionLink and sourceName — never one without the other", () => {
      for (const option of importService.importOptions) {
        expect(!!option.instructionLink).toEqual(!!option.sourceName);
      }
    });
  });

  describe("getImporterInstance", () => {
    describe("Get bitPasswordProtected importer", () => {
      let importer: Importer;
      const organizationId = Utils.newGuid() as OrganizationId;
      const password = Utils.newGuid();
      const promptForPassword_callback = async () => {
        return password;
      };

      beforeEach(() => {
        importer = importService.getImporter(
          "bitwardenpasswordprotected",
          promptForPassword_callback,
          organizationId,
        );
      });

      it("returns an instance of BitwardenPasswordProtectedImporter", () => {
        expect(importer).toBeInstanceOf(BitwardenPasswordProtectedImporter);
      });

      it("has the promptForPassword_callback set", async () => {
        // Cast to any to access private property. Note: assumes instance of BitwardenPasswordProtectedImporter
        expect((importer as any).promptForPassword_callback).not.toBeNull();
        expect(await (importer as any).promptForPassword_callback()).toEqual(password);
      });

      it("has the appropriate organization Id", () => {
        expect(importer.organizationId).toEqual(organizationId);
      });
    });
  });

  describe("setImportTarget", () => {
    const organizationId = Utils.newGuid() as OrganizationId;

    let importResult: ImportResult;

    beforeEach(() => {
      importResult = new ImportResult();
    });

    it("empty importTarget does nothing", async () => {
      await importService["setImportTarget"](importResult, null, null);
      expect(importResult.folders.length).toBe(0);
      expect(importResult.targetFolderIncluded).toBe(false);
    });

    const mockImportTargetFolder = new FolderView();
    mockImportTargetFolder.id = "myImportTarget";
    mockImportTargetFolder.name = "myImportTarget";

    it("passing importTarget adds it to folders", async () => {
      await importService["setImportTarget"](importResult, null, mockImportTargetFolder);
      expect(importResult.folders.length).toBe(1);
      expect(importResult.folders[0]).toBe(mockImportTargetFolder);
      expect(importResult.targetFolderIncluded).toBe(true);
    });

    const mockFolder1 = new FolderView();
    mockFolder1.id = "folder1";
    mockFolder1.name = "folder1";

    const mockFolder2 = new FolderView();
    mockFolder2.id = "folder2";
    mockFolder2.name = "folder2";

    it("passing importTarget sets it as new root for all existing folders", async () => {
      importResult.folders.push(mockFolder1);
      importResult.folders.push(mockFolder2);

      await importService["setImportTarget"](importResult, null, mockImportTargetFolder);
      expect(importResult.folders.length).toBe(3);
      expect(importResult.folders[0]).toBe(mockImportTargetFolder);
      expect(importResult.folders[1].name).toBe(
        `${mockImportTargetFolder.name}/${mockFolder1.name}`,
      );
      expect(importResult.folders[2].name).toBe(
        `${mockImportTargetFolder.name}/${mockFolder2.name}`,
      );
    });

    const mockName = "myImportTarget";
    const mockId = "myImportTarget" as CollectionId;
    const mockImportTargetCollection = new CollectionView({
      name: mockName,
      id: mockId,
      organizationId,
    });

    const mockName1 = "collection1";
    const mockId1 = "collection1" as CollectionId;
    const mockCollection1 = new CollectionView({
      name: mockName1,
      id: mockId1,
      organizationId,
    });

    const mockName2 = "collection2";
    const mockId2 = "collection2" as CollectionId;
    const mockCollection2 = new CollectionView({
      name: mockName2,
      id: mockId2,
      organizationId,
    });

    it("passing importTarget adds it to collections", async () => {
      await importService["setImportTarget"](
        importResult,
        organizationId,
        mockImportTargetCollection,
      );
      expect(importResult.collections.length).toBe(1);
      expect(importResult.collections[0]).toBe(mockImportTargetCollection);
      expect(importResult.targetCollectionIncluded).toBe(true);
    });

    it("passing importTarget sets it as new root for all existing collections", async () => {
      importResult.collections.push(mockCollection1);
      importResult.collections.push(mockCollection2);

      await importService["setImportTarget"](
        importResult,
        organizationId,
        mockImportTargetCollection,
      );
      expect(importResult.collections.length).toBe(3);
      expect(importResult.collections[0]).toBe(mockImportTargetCollection);
      expect(importResult.collections[1].name).toBe(
        `${mockImportTargetCollection.name}/${mockCollection1.name}`,
      );
      expect(importResult.collections[2].name).toBe(
        `${mockImportTargetCollection.name}/${mockCollection2.name}`,
      );
    });

    it("passing importTarget as undefined on setImportTarget with organizationId throws error", async () => {
      const setImportTargetMethod = importService["setImportTarget"](
        null,
        organizationId,
        new Object() as FolderView,
      );

      await expect(setImportTargetMethod).rejects.toThrow();
    });

    it("passing importTarget as undefined on setImportTarget throws error", async () => {
      const setImportTargetMethod = importService["setImportTarget"](
        null,
        undefined,
        new Object() as CollectionView,
      );

      await expect(setImportTargetMethod).rejects.toThrow();
    });

    it("passing importTarget, collectionRelationship has the expected values", async () => {
      importResult.ciphers.push(createCipher({ name: "cipher1" }));
      importResult.ciphers.push(createCipher({ name: "cipher2" }));
      importResult.collectionRelationships.push([0, 0]);
      importResult.collections.push(mockCollection1);
      importResult.collections.push(mockCollection2);

      await importService["setImportTarget"](
        importResult,
        organizationId,
        mockImportTargetCollection,
      );
      expect(importResult.collectionRelationships.length).toEqual(2);
      expect(importResult.collectionRelationships[0]).toEqual([1, 0]);
      expect(importResult.collectionRelationships[1]).toEqual([0, 1]);
    });

    it("passing importTarget, folderRelationship has the expected values", async () => {
      importResult.folders.push(mockFolder1);
      importResult.folders.push(mockFolder2);

      importResult.ciphers.push(createCipher({ name: "cipher1", folderId: mockFolder1.id }));
      importResult.ciphers.push(createCipher({ name: "cipher2" }));
      importResult.folderRelationships.push([0, 0]);

      await importService["setImportTarget"](importResult, undefined, mockImportTargetFolder);
      expect(importResult.folderRelationships.length).toEqual(2);
      expect(importResult.folderRelationships[0]).toEqual([1, 0]);
      expect(importResult.folderRelationships[1]).toEqual([0, 1]);
    });

    it("passing importTarget assigns it to ciphers whose folderId has no folder relationship", async () => {
      // Bitwarden JSON exports keep the source vault's folder id on each item
      importResult.ciphers.push(createCipher({ name: "cipher1", folderId: "source-folder-id" }));

      await importService["setImportTarget"](importResult, undefined, mockImportTargetFolder);

      expect(importResult.ciphers[0].folderId).toBe(mockImportTargetFolder.id);
      expect(importResult.folderRelationships).toEqual([[0, 0]]);
    });

    it("If importTarget is of type DefaultUserCollection sets it as new root for all ciphers as nesting is not supported", async () => {
      importResult.collections.push(mockCollection1);
      importResult.collections.push(mockCollection2);
      importResult.ciphers.push(createCipher({ name: "cipher1" }));
      importResult.ciphers.push(createCipher({ name: "cipher2" }));
      importResult.ciphers.push(createCipher({ name: "cipher3" }));

      importResult.collectionRelationships.push([0, 0]);
      importResult.collectionRelationships.push([1, 1]);
      importResult.collectionRelationships.push([2, 0]);

      mockImportTargetCollection.type = CollectionTypes.DefaultUserCollection;
      await importService["setImportTarget"](
        importResult,
        organizationId,
        mockImportTargetCollection,
      );
      expect(importResult.collections.length).toBe(1);
      expect(importResult.collections[0]).toBe(mockImportTargetCollection);
      expect(importResult.targetCollectionIncluded).toBe(true);

      expect(importResult.collectionRelationships.length).toEqual(3);
      expect(importResult.collectionRelationships[0]).toEqual([0, 0]);
      expect(importResult.collectionRelationships[1]).toEqual([1, 0]);
      expect(importResult.collectionRelationships[2]).toEqual([2, 0]);

      expect(importResult.collectionRelationships.map((r) => r[0])).toEqual([0, 1, 2]);
      expect(importResult.collectionRelationships.every((r) => r[1] === 0)).toBe(true);
    });

    it("If importTarget is of type DefaultUserCollection throw an error if trying to import cipher with multiple collections", async () => {
      importResult.collections.push(mockCollection1);
      importResult.collections.push(mockCollection2);
      importResult.ciphers.push(createCipher({ name: "cipher1" }));
      importResult.collectionRelationships.push([0, 0], [0, 1]);

      mockImportTargetCollection.type = CollectionTypes.DefaultUserCollection;
      const setImportTargetMethod = importService["setImportTarget"](
        importResult,
        organizationId,
        mockImportTargetCollection,
      );
      await expect(setImportTargetMethod).rejects.toThrow();
    });

    it("If importTarget is of type DefaultUserCollection and import has folders, preserve them", async () => {
      importResult.folders.push(mockFolder1);
      importResult.folders.push(mockFolder2);
      importResult.ciphers.push(createCipher({ name: "cipher1", folderId: mockFolder1.id }));
      importResult.ciphers.push(createCipher({ name: "cipher2", folderId: mockFolder2.id }));

      mockImportTargetCollection.type = CollectionTypes.DefaultUserCollection;
      await importService["setImportTarget"](
        importResult,
        organizationId,
        mockImportTargetCollection,
      );

      expect(importResult.folders.length).toEqual(2);
      expect(importResult.folders[0].name).toEqual(mockFolder1.name);
      expect(importResult.folders[1].name).toEqual(mockFolder2.name);
      expect(importResult.folderRelationships.length).toEqual(2);
      expect(importResult.folderRelationships[0]).toEqual([0, 0]);
      expect(importResult.folderRelationships[1]).toEqual([1, 1]);
      expect(importResult.collectionRelationships.length).toEqual(2);
      expect(importResult.collectionRelationships[0]).toEqual([0, 0]);
      expect(importResult.collectionRelationships[1]).toEqual([1, 0]);
    });

    it("If importTarget is of type DefaultUserCollection and import has no folders, convert collections to folders", async () => {
      importResult.collections.push(mockCollection1);
      importResult.collections.push(mockCollection2);
      importResult.ciphers.push(
        createCipher({ name: "cipher1", collectionIds: [mockCollection1.id] }),
      );
      importResult.ciphers.push(
        createCipher({ name: "cipher2", collectionIds: [mockCollection2.id] }),
      );

      mockImportTargetCollection.type = CollectionTypes.DefaultUserCollection;
      await importService["setImportTarget"](
        importResult,
        organizationId,
        mockImportTargetCollection,
      );

      expect(importResult.collections.length).toEqual(1);
      expect(importResult.collectionRelationships.length).toEqual(2);
      expect(importResult.collectionRelationships[0]).toEqual([0, 0]);
      expect(importResult.collectionRelationships[1]).toEqual([1, 0]);
      expect(importResult.folders.length).toEqual(2);
      expect(importResult.folders[0].name).toEqual(mockCollection1.name);
      expect(importResult.folders[1].name).toEqual(mockCollection2.name);
      expect(importResult.targetCollectionIncluded).toBe(true);
      expect(importResult.targetFolderIncluded).toBe(false);
    });
  });

  describe("handleIndividualImport", () => {
    it("sends folder requests without an id when folder has no id", async () => {
      const importResult = new ImportResult();
      const folderView = new FolderView();
      folderView.name = "Test Folder";
      importResult.folders.push(folderView);

      const encryptedFolder = new Folder();
      encryptedFolder.id = "";
      encryptedFolder.name = new EncString("2.encryptedName");
      folderService.encrypt.mockResolvedValue(encryptedFolder);

      cipherService.encryptMany.mockResolvedValue([]);
      keyService.userKey$.mockReturnValue(of(null));

      const userId = "test-user-id" as UserId;
      await importService["handleIndividualImport"](importResult, userId);

      const request = importApiService.postImportCiphers.mock.calls[0][0];
      expect(request.folders).toHaveLength(1);
      expect(request.folders[0]).toBeInstanceOf(FolderWithOptionalIdRequest);
      expect(request.folders[0].name).toBe("2.encryptedName");
      expect(request.folders[0].id).toBeUndefined();
    });

    it("sends folder requests with an id when folder has an id", async () => {
      const importResult = new ImportResult();
      const folderView = new FolderView();
      folderView.name = "Test Folder";
      importResult.folders.push(folderView);

      const encryptedFolder = new Folder();
      encryptedFolder.id = "folder-id-123";
      encryptedFolder.name = new EncString("2.encryptedName");
      folderService.encrypt.mockResolvedValue(encryptedFolder);

      cipherService.encryptMany.mockResolvedValue([]);
      keyService.userKey$.mockReturnValue(of(null));

      const userId = "test-user-id" as UserId;
      await importService["handleIndividualImport"](importResult, userId);

      const request = importApiService.postImportCiphers.mock.calls[0][0];
      expect(request.folders).toHaveLength(1);
      expect(request.folders[0]).toBeInstanceOf(FolderWithOptionalIdRequest);
      expect(request.folders[0].name).toBe("2.encryptedName");
      expect(request.folders[0].id).toBe("folder-id-123");
    });
  });

  describe("importWithSdk", () => {
    const userId = Utils.newGuid() as UserId;
    const credentials: SdkImportCredentials = {
      kind: "passwordWithKeyFile",
      password: "master-pw",
      keyFile: null,
    };
    const file = new Uint8Array([1, 2, 3]);
    const summary = { ciphers: [{ type: CipherType.Login, count: 1 }], folders: 0, collections: 0 };

    // The real KdbxSdkImporter strategy runs (resolved from the registry); only the SDK client is
    // mocked, so these also cover the registry wiring + the strategy's option mapping.
    let importKdbx: jest.Mock;

    beforeEach(() => {
      importKdbx = jest.fn().mockResolvedValue(summary);
      const sdkValue = { importers: jest.fn().mockReturnValue({ import_kdbx: importKdbx }) };
      const sdkClient = {
        take: jest.fn().mockReturnValue({ value: sdkValue, [Symbol.dispose]: jest.fn() }),
      };
      sdkService.userClient$.mockReturnValue(of(sdkClient) as any);
      accountService.activeAccount$ = of({ id: userId } as any);
      (restrictedItemTypesService as any).restricted$ = of([]);
      i18nService.t.mockImplementation((key) => key);
    });

    it("imports into the personal vault, passing the target folder", async () => {
      const target = new FolderView();
      target.id = Utils.newGuid();
      target.name = "My Folder";

      const result = await importService.importWithSdk(
        "keepasskdbx",
        file,
        credentials,
        null,
        target,
        false,
      );

      expect(result).toBe(summary);
      expect(importKdbx).toHaveBeenCalledWith(file, "master-pw", undefined, {
        organization_id: undefined,
        target_folder: { id: target.id, name: "My Folder" },
        target_collection: undefined,
        restricted_types: [],
      });
    });

    it("imports into an organization, passing the target collection", async () => {
      const organizationId = Utils.newGuid() as OrganizationId;
      const target = new CollectionView({
        id: Utils.newGuid() as CollectionId,
        name: "Shared",
        organizationId,
      });

      await importService.importWithSdk(
        "keepasskdbx",
        file,
        credentials,
        organizationId,
        target,
        false,
      );

      expect(importKdbx).toHaveBeenCalledWith(file, "master-pw", undefined, {
        organization_id: organizationId,
        target_folder: undefined,
        target_collection: {
          id: target.id,
          name: "Shared",
          type: toSdkCollectionType(target.type),
        },
        restricted_types: [],
      });
    });

    it("throws importUnassignedItemsError for an org import with no target and no permission", async () => {
      const organizationId = Utils.newGuid() as OrganizationId;

      await expect(
        importService.importWithSdk("keepasskdbx", file, credentials, organizationId, null, false),
      ).rejects.toThrow("importUnassignedItemsError");
      expect(importKdbx).not.toHaveBeenCalled();
    });

    it("allows an org import with no target when the user has import/export permission", async () => {
      const organizationId = Utils.newGuid() as OrganizationId;

      await importService.importWithSdk(
        "keepasskdbx",
        file,
        credentials,
        organizationId,
        null,
        true,
      );

      expect(importKdbx).toHaveBeenCalledWith(
        file,
        "master-pw",
        undefined,
        expect.objectContaining({
          organization_id: organizationId,
          target_collection: undefined,
        }),
      );
    });

    it("forwards restricted cipher types to the SDK options", async () => {
      (restrictedItemTypesService as any).restricted$ = of([{ cipherType: CipherType.Card }]);

      await importService.importWithSdk("keepasskdbx", file, credentials, null, null, false);

      expect(importKdbx).toHaveBeenCalledWith(
        file,
        "master-pw",
        undefined,
        expect.objectContaining({ restricted_types: [CipherType.Card] }),
      );
    });

    it("forwards the key file when provided", async () => {
      const keyFile = new Uint8Array([9, 9]);

      await importService.importWithSdk(
        "keepasskdbx",
        file,
        { kind: "passwordWithKeyFile", password: "pw", keyFile },
        null,
        null,
        false,
      );

      expect(importKdbx).toHaveBeenCalledWith(file, "pw", keyFile, expect.anything());
    });

    it("throws for an unregistered SDK importer", async () => {
      await expect(
        importService.importWithSdk("bitwardencsv", file, credentials, null, null, false),
      ).rejects.toThrow("No SDK importer registered");
    });

    it("throws when the SDK client is unavailable", async () => {
      sdkService.userClient$.mockReturnValue(of(null) as any);

      await expect(
        importService.importWithSdk("keepasskdbx", file, credentials, null, null, false),
      ).rejects.toThrow("SDK not available");
    });
  });

  describe("importImportResult restricted types", () => {
    const resultWith = (...types: CipherType[]) => {
      const result = new ImportResult();
      result.success = true;
      result.ciphers = types.map((type) => Object.assign(new CipherView(), { type, name: "item" }));
      return result;
    };

    beforeEach(() => {
      accountService.activeAccount$ = of({ id: "user-1" } as any);
      i18nService.t.mockImplementation((key) => key);
      importService["handleIndividualImport"] = jest.fn();
      importService["handleOrganizationalImport"] = jest.fn();
      // Only org-1 allows cards.
      (restrictedItemTypesService as any).restricted$ = of([
        { cipherType: CipherType.Card, allowViewOrgIds: ["org-1"] },
      ]);
    });

    it("removes every restricted type from a personal import", async () => {
      const result = resultWith(CipherType.Login, CipherType.Card);

      await importService.importImportResult(result);

      expect(result.ciphers.map((c) => c.type)).toEqual([CipherType.Login]);
    });

    it("removes every restricted type from an organization import, even into an org that allows it", async () => {
      const result = resultWith(CipherType.Login, CipherType.Card);

      await importService.importImportResult(result, "org-1" as OrganizationId, null, true);

      expect(result.ciphers.map((c) => c.type)).toEqual([CipherType.Login]);
    });
  });

  describe("importImportResult SSH keys", () => {
    const sshKeyCipher = (privateKey: string) =>
      Object.assign(new CipherView(), {
        type: CipherType.SshKey,
        name: "item",
        sshKey: Object.assign(new SshKeyView(), {
          privateKey,
          publicKey: "request_public_key",
          keyFingerprint: "request_fingerprint",
        }),
      });
    const loginCipher = () =>
      Object.assign(new CipherView(), { type: CipherType.Login, name: "item" });

    beforeEach(() => {
      accountService.activeAccount$ = of({ id: "user-1" } as any);
      i18nService.t.mockImplementation((key) => key);
      importService["handleIndividualImport"] = jest.fn();
      importService["handleOrganizationalImport"] = jest.fn();
      (restrictedItemTypesService as any).restricted$ = of([]);

      // "bad" keys fail to parse; any other key imports as `imported_<key>`.
      jest.mocked(sdkInternal.import_ssh_key).mockImplementation((key: string) => {
        if (key.startsWith("bad")) {
          throw { variant: "Parsing" };
        }
        return {
          privateKey: `imported_${key}`,
          publicKey: "ssh-ed25519 AAAA",
          fingerprint: "SHA256:fingerprint",
        } as sdkInternal.SshKeyView;
      });
    });

    it("stores each SSH key as the SDK imports it", async () => {
      const result = new ImportResult();
      result.success = true;
      result.ciphers = [sshKeyCipher("key")];

      await importService.importImportResult(result);

      expect(sdkInternal.import_ssh_key).toHaveBeenCalledWith("key");
      expect(result.ciphers[0].sshKey.privateKey).toBe("imported_key");
      expect(result.ciphers[0].sshKey.publicKey).toBe("ssh-ed25519 AAAA");
      expect(result.ciphers[0].sshKey.keyFingerprint).toBe("SHA256:fingerprint");
    });

    it("skips SSH keys the SDK cannot import and reports them by position", async () => {
      const result = new ImportResult();
      result.success = true;
      result.ciphers = [loginCipher(), sshKeyCipher("bad_key"), sshKeyCipher("key")];

      await importService.importImportResult(result);

      expect(result.ciphers.map((c) => c.type)).toEqual([CipherType.Login, CipherType.SshKey]);
      expect(result.ciphers[1].sshKey.privateKey).toBe("imported_key");
      expect(result.errors).toEqual([
        new ImportRecordError("2", ImportRecordErrorReason.SshKeyParseFailed),
      ]);
    });

    it("keeps folder and collection relationships on the remaining items", async () => {
      const result = new ImportResult();
      result.success = true;
      result.ciphers = [sshKeyCipher("bad_key"), loginCipher(), sshKeyCipher("key")];
      result.folderRelationships = [
        [0, 0],
        [1, 1],
        [2, 2],
      ];
      result.collectionRelationships = [
        [0, 0],
        [2, 1],
      ];

      await importService.importImportResult(result);

      expect(result.folderRelationships).toEqual([
        [0, 1],
        [1, 2],
      ]);
      expect(result.collectionRelationships).toEqual([[1, 1]]);
    });
  });

  describe("1Password", () => {
    const userId = Utils.newGuid() as UserId;
    const summary: OnePasswordImportSummary = {
      imported: { ciphers: [{ type: CipherType.Login, count: 1 }], folders: 0, collections: 0 },
      skipped_vaults: [],
      skipped_items: [],
    };
    const ssoRequest = {
      credentials: {
        username: "user@example.com",
        sign_in_address: { subdomain: "my", domain: "Global" },
      },
      ui: { performSsoLogin: jest.fn(), beginSsoEnrollment: jest.fn() },
    } as OnePasswordSsoImportRequest;
    const passwordRequest = {
      credentials: {
        username: "user@example.com",
        password: "pw",
        account_key: "A3-KEY",
        sign_in_address: { subdomain: "my", domain: "Global" },
      },
      twoFactorUi: { provideTotp: jest.fn() },
    } as OnePasswordImportRequest;

    let importOnePassword: jest.Mock;
    let importOnePasswordSso: jest.Mock;
    let onePasswordSignInMethods: jest.Mock;

    beforeEach(() => {
      importOnePassword = jest.fn().mockResolvedValue(summary);
      importOnePasswordSso = jest.fn().mockResolvedValue(summary);
      onePasswordSignInMethods = jest.fn().mockResolvedValue({ password: false, sso: true });
      const sdkValue = {
        importers: jest.fn().mockReturnValue({
          import_onepassword: importOnePassword,
          import_onepassword_sso: importOnePasswordSso,
          onepassword_sign_in_methods: onePasswordSignInMethods,
        }),
      };
      const sdkClient = {
        take: jest.fn().mockReturnValue({ value: sdkValue, [Symbol.dispose]: jest.fn() }),
      };
      sdkService.userClient$.mockReturnValue(of(sdkClient) as any);
      accountService.activeAccount$ = of({ id: userId } as any);
      (restrictedItemTypesService as any).restricted$ = of([]);
      i18nService.t.mockImplementation((key) => key);
    });

    describe("importOnePasswordSso", () => {
      it("imports into the personal vault, passing the target folder", async () => {
        const target = new FolderView();
        target.id = Utils.newGuid();
        target.name = "My Folder";

        const result = await importService.importOnePasswordSso(ssoRequest, null, target, false);

        expect(result).toBe(summary);
        expect(importOnePasswordSso).toHaveBeenCalledWith(ssoRequest.credentials, ssoRequest.ui, {
          organization_id: undefined,
          target_folder: { id: target.id, name: "My Folder" },
          target_collection: undefined,
          restricted_types: [],
        });
      });

      it("imports into an organization, passing the target collection", async () => {
        const organizationId = Utils.newGuid() as OrganizationId;
        const target = new CollectionView({
          id: Utils.newGuid() as CollectionId,
          name: "Shared",
          organizationId,
        });

        await importService.importOnePasswordSso(ssoRequest, organizationId, target, false);

        expect(importOnePasswordSso).toHaveBeenCalledWith(ssoRequest.credentials, ssoRequest.ui, {
          organization_id: organizationId,
          target_folder: undefined,
          target_collection: {
            id: target.id,
            name: "Shared",
            type: toSdkCollectionType(target.type),
          },
          restricted_types: [],
        });
      });

      it("throws importUnassignedItemsError for an org import with no target and no permission", async () => {
        const organizationId = Utils.newGuid() as OrganizationId;

        await expect(
          importService.importOnePasswordSso(ssoRequest, organizationId, null, false),
        ).rejects.toThrow("importUnassignedItemsError");
        expect(importOnePasswordSso).not.toHaveBeenCalled();
      });

      it("forwards restricted cipher types to the SDK options", async () => {
        (restrictedItemTypesService as any).restricted$ = of([{ cipherType: CipherType.Card }]);

        await importService.importOnePasswordSso(ssoRequest, null, null, false);

        expect(importOnePasswordSso).toHaveBeenCalledWith(
          ssoRequest.credentials,
          ssoRequest.ui,
          expect.objectContaining({ restricted_types: [CipherType.Card] }),
        );
      });

      it("throws when the SDK client is unavailable", async () => {
        sdkService.userClient$.mockReturnValue(of(null) as any);

        await expect(
          importService.importOnePasswordSso(ssoRequest, null, null, false),
        ).rejects.toThrow("SDK not available");
      });
    });

    describe("onePasswordSignInMethods", () => {
      it("asks the SDK how the account signs in", async () => {
        const signInAddress = { subdomain: "my", domain: "Global" } as const;

        const result = await importService.onePasswordSignInMethods(
          "user@example.com",
          signInAddress,
        );

        expect(result).toEqual({ password: false, sso: true });
        expect(onePasswordSignInMethods).toHaveBeenCalledWith("user@example.com", signInAddress);
      });

      it("throws when the SDK client is unavailable", async () => {
        sdkService.userClient$.mockReturnValue(of(null) as any);

        await expect(
          importService.onePasswordSignInMethods("user@example.com", {
            subdomain: "my",
            domain: "Global",
          }),
        ).rejects.toThrow("SDK not available");
      });
    });

    describe("importOnePassword", () => {
      it("signs in with the password and the two-factor prompt", async () => {
        const result = await importService.importOnePassword(passwordRequest, null, null, false);

        expect(result).toBe(summary);
        expect(importOnePassword).toHaveBeenCalledWith(
          passwordRequest.credentials,
          passwordRequest.twoFactorUi,
          expect.objectContaining({ organization_id: undefined, restricted_types: [] }),
        );
      });
    });
  });
});

function createCipher(options: Partial<CipherView> = {}) {
  const cipher = new CipherView();

  cipher.name = options.name;
  cipher.type = options.type;
  cipher.folderId = options.folderId;
  cipher.collectionIds = options.collectionIds;
  cipher.organizationId = options.organizationId;

  return cipher;
}
