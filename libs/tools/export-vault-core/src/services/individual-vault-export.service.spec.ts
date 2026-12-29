import { mock, MockProxy } from "jest-mock-extended";
import * as JSZip from "jszip";
import * as papa from "papaparse";
import { BehaviorSubject, of } from "rxjs";

import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { CipherWithIdExport } from "@bitwarden/common/models/export/cipher-with-ids.export";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { SdkLoadService } from "@bitwarden/common/platform/abstractions/sdk/sdk-load.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { BuildTestObject, GetUniqueString } from "@bitwarden/common/spec";
import { CipherId, emptyGuid, UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { FolderService } from "@bitwarden/common/vault/abstractions/folder/folder.service.abstraction";
import { CipherType, FieldType } from "@bitwarden/common/vault/enums";
import { AttachmentData } from "@bitwarden/common/vault/models/data/attachment.data";
import { CipherData } from "@bitwarden/common/vault/models/data/cipher.data";
import { Attachment } from "@bitwarden/common/vault/models/domain/attachment";
import { Cipher } from "@bitwarden/common/vault/models/domain/cipher";
import { Folder } from "@bitwarden/common/vault/models/domain/folder";
import { Login } from "@bitwarden/common/vault/models/domain/login";
import { AttachmentResponse } from "@bitwarden/common/vault/models/response/attachment.response";
import { AttachmentView } from "@bitwarden/common/vault/models/view/attachment.view";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { FieldView } from "@bitwarden/common/vault/models/view/field.view";
import { FolderView } from "@bitwarden/common/vault/models/view/folder.view";
import { LoginView } from "@bitwarden/common/vault/models/view/login.view";
import {
  RestrictedCipherType,
  RestrictedItemTypesService,
} from "@bitwarden/common/vault/services/restricted-item-types.service";
import { KdfConfigService, KeyService } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import {
  DEFAULT_KDF_CONFIG,
  EncryptedString,
  EncryptService,
  EncString,
  KdfType,
  KeyGenerationService,
  PBKDF2KdfConfig,
} from "@bitwarden/legacy-crypto";
import { SdkRandomNumberClient } from "@bitwarden/sdk-internal";

import {
  BitwardenJsonExport,
  ExportedVault,
  ExportedVaultAsBlob,
  ExportedVaultAsString,
} from "../types";

import { IndividualVaultExportService } from "./individual-vault-export.service";

const UserCipherViews = [
  generateCipherView(false),
  generateCipherView(false),
  generateCipherView(true),
];

const UserCipherDomains = [
  generateCipherDomain(false),
  generateCipherDomain(false),
  generateCipherDomain(true),
];

const UserFolderViews = [generateFolderView(), generateFolderView()];

const UserFolders = [generateFolder(), generateFolder()];

function generateCipherView(deleted: boolean) {
  return BuildTestObject(
    {
      id: GetUniqueString("id"),
      notes: GetUniqueString("notes"),
      type: CipherType.Login,
      login: BuildTestObject<LoginView>(
        {
          username: GetUniqueString("username"),
          password: GetUniqueString("password"),
        },
        LoginView,
      ),
      collectionIds: null,
      deletedDate: deleted ? new Date() : null,
    },
    CipherView,
  );
}

function generateCipherDomain(deleted: boolean) {
  return BuildTestObject(
    {
      id: GetUniqueString("id"),
      notes: new EncString(GetUniqueString("notes")),
      type: CipherType.Login,
      login: BuildTestObject<Login>(
        {
          username: new EncString(GetUniqueString("username")),
          password: new EncString(GetUniqueString("password")),
        },
        Login,
      ),
      collectionIds: null,
      deletedDate: deleted ? new Date() : null,
    },
    Cipher,
  );
}

function generateFolderView() {
  return BuildTestObject(
    {
      id: GetUniqueString("id"),
      name: GetUniqueString("name"),
      revisionDate: new Date(),
    },
    FolderView,
  );
}

function generateFolder() {
  const actual = Folder.fromJSON({
    revisionDate: new Date("2022-08-04T01:06:40.441Z").toISOString(),
    name: "name" as EncryptedString,
    id: "id",
  });
  return actual;
}

function expectEqualCiphers(ciphers: CipherView[] | Cipher[], jsonResult: string) {
  const actual = JSON.stringify(JSON.parse(jsonResult).items);
  const items: CipherWithIdExport[] = [];
  ciphers.forEach((c: CipherView | Cipher) => {
    const item = new CipherWithIdExport();
    item.build(c);
    items.push(item);
  });

  expect(actual).toEqual(JSON.stringify(items));
}

function expectEqualFolderViews(folderViews: FolderView[] | Folder[], jsonResult: string) {
  const actual = JSON.parse(jsonResult).folders;
  const folders: FolderResponse[] = [];
  folderViews.forEach((c) => {
    const folder = new FolderResponse();
    folder.id = c.id;
    folder.name = c.name.toString();
    folders.push(folder);
  });

  expect(actual.length).toBeGreaterThan(0);
  expect(actual).toEqual(folders);
}

function expectEqualFolders(folders: Folder[], jsonResult: string) {
  const actual = JSON.parse(jsonResult).folders;

  const expected = folders.map((c) => ({
    id: c.id,
    name: c.name?.encryptedString,
  }));

  expect(actual.length).toBeGreaterThan(0);
  expect(actual).toEqual(expected);
}

describe("VaultExportService", () => {
  let exportService: IndividualVaultExportService;
  let cipherService: MockProxy<CipherService>;
  let keyGenerationService: MockProxy<KeyGenerationService>;
  let folderService: MockProxy<FolderService>;
  let keyService: MockProxy<KeyService>;
  let encryptService: MockProxy<EncryptService>;
  let kdfConfigService: MockProxy<KdfConfigService>;
  let apiService: MockProxy<ApiService>;
  let restrictedSubject: BehaviorSubject<RestrictedCipherType[]>;
  let restrictedItemTypesService: Partial<RestrictedItemTypesService>;
  let logService: MockProxy<LogService>;
  let fetchMock: jest.Mock;

  const userId = emptyGuid as UserId;

  beforeEach(() => {
    cipherService = mock<CipherService>();
    keyGenerationService = mock<KeyGenerationService>();
    folderService = mock<FolderService>();
    keyService = mock<KeyService>();
    encryptService = mock<EncryptService>();
    kdfConfigService = mock<KdfConfigService>();
    apiService = mock<ApiService>();
    logService = mock<LogService>();

    Object.defineProperty(SdkLoadService, "Ready", {
      value: Promise.resolve(),
      configurable: true,
    });
    jest.spyOn(SdkRandomNumberClient.prototype, "gen_bytes").mockReturnValue(new Uint8Array(16));

    keyService.userKey$.mockReturnValue(new BehaviorSubject("mockOriginalUserKey" as any));
    restrictedSubject = new BehaviorSubject<RestrictedCipherType[]>([]);
    restrictedItemTypesService = {
      restricted$: restrictedSubject,
      isCipherRestricted: jest.fn().mockReturnValue(false),
      isCipherRestricted$: jest.fn().mockReturnValue(of(false)),
    };

    fetchMock = jest.fn().mockResolvedValue({});
    global.fetch = fetchMock;

    const attachmentResponse = {
      id: GetUniqueString("id"),
      url: "https://someurl.com",
      fileName: "fileName",
      key: GetUniqueString("key"),
      size: "size",
      sizeName: "sizeName",
    } as AttachmentResponse;

    folderService.folderViews$.mockReturnValue(of(UserFolderViews));
    folderService.folders$.mockReturnValue(of(UserFolders));
    kdfConfigService.getKdfConfig.mockResolvedValue(DEFAULT_KDF_CONFIG);
    encryptService.encryptString.mockResolvedValue(new EncString("encrypted"));
    apiService.getAttachmentData.mockResolvedValue(attachmentResponse);

    exportService = new IndividualVaultExportService(
      folderService,
      cipherService,
      keyGenerationService,
      keyService,
      encryptService,
      kdfConfigService,
      apiService,
      restrictedItemTypesService as RestrictedItemTypesService,
      logService,
    );
  });

  it("exports unencrypted user ciphers", async () => {
    cipherService.getAllDecrypted.mockResolvedValue(UserCipherViews.slice(0, 1));

    const actual = await exportService.getExport(userId, "json");
    expect(typeof actual.data).toBe("string");
    const exportedData = actual as ExportedVaultAsString;
    expectEqualCiphers(UserCipherViews.slice(0, 1), exportedData.data);
  });

  it("exports encrypted json user ciphers", async () => {
    cipherService.getAll.mockResolvedValue(UserCipherDomains.slice(0, 1));

    const actual = await exportService.getExport(userId, "encrypted_json");
    expect(typeof actual.data).toBe("string");
    const exportedData = actual as ExportedVaultAsString;
    expectEqualCiphers(UserCipherDomains.slice(0, 1), exportedData.data);
  });

  it("exports the sealed data of blob ciphers in encrypted json", async () => {
    const sealedData = '{"format_version":1,"wrapped_cek":"2.a|b|c","envelope":"g1hH"}';
    const blobCipher = generateCipherDomain(false);
    blobCipher.name = undefined;
    blobCipher.login = undefined;
    blobCipher.data = sealedData;
    blobCipher.key = new EncString("CIPHER_KEY");
    cipherService.getAll.mockResolvedValue([blobCipher]);

    const actual = (await exportService.getExport(
      userId,
      "encrypted_json",
    )) as ExportedVaultAsString;

    const [item] = JSON.parse(actual.data).items;
    expect(item.data).toBe(sealedData);
    expect(item.name).toBeUndefined();
    expect(item.login).toBeUndefined();
    expect(item.key).toBe("CIPHER_KEY");
  });

  it("does not unencrypted export trashed user items", async () => {
    cipherService.getAllDecrypted.mockResolvedValue(UserCipherViews);

    const actual = await exportService.getExport(userId, "json");
    expect(typeof actual.data).toBe("string");
    const exportedData = actual as ExportedVaultAsString;
    expectEqualCiphers(UserCipherViews.slice(0, 2), exportedData.data);
  });

  it("does not encrypted export trashed user items", async () => {
    cipherService.getAll.mockResolvedValue(UserCipherDomains);

    const actual = await exportService.getExport(userId, "encrypted_json");
    expect(typeof actual.data).toBe("string");
    const exportedData = actual as ExportedVaultAsString;
    expectEqualCiphers(UserCipherDomains.slice(0, 2), exportedData.data);
  });

  it("does not unencrypted export restricted user items", async () => {
    restrictedSubject.next([{ cipherType: CipherType.Card, allowViewOrgIds: [] }]);
    const cardCipher = generateCipherView(false);
    cardCipher.type = CipherType.Card;

    (restrictedItemTypesService.isCipherRestricted as jest.Mock)
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true) // cardCipher - restricted
      .mockReturnValueOnce(false);

    const testCiphers = [UserCipherViews[0], cardCipher, UserCipherViews[1]];
    cipherService.getAllDecrypted.mockResolvedValue(testCiphers);

    const actual = await exportService.getExport(userId, "json");
    expect(typeof actual.data).toBe("string");
    const exportedData = actual as ExportedVaultAsString;

    expectEqualCiphers([UserCipherViews[0], UserCipherViews[1]], exportedData.data);
  });

  it("does not encrypted export restricted user items", async () => {
    restrictedSubject.next([{ cipherType: CipherType.Card, allowViewOrgIds: [] }]);
    const cardCipher = generateCipherDomain(false);
    cardCipher.type = CipherType.Card;

    (restrictedItemTypesService.isCipherRestricted as jest.Mock)
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true) // cardCipher - restricted
      .mockReturnValueOnce(false);

    const testCiphers = [UserCipherDomains[0], cardCipher, UserCipherDomains[1]];
    cipherService.getAll.mockResolvedValue(testCiphers);

    const actual = await exportService.getExport(userId, "encrypted_json");
    expect(typeof actual.data).toBe("string");
    const exportedData = actual as ExportedVaultAsString;

    expectEqualCiphers([UserCipherDomains[0], UserCipherDomains[1]], exportedData.data);
  });

  it("exports custom fields without a value as empty in csv exports", async () => {
    const cipher = generateCipherView(false);
    cipher.fields = [
      BuildTestObject({ name: "Text", value: "value", type: FieldType.Text }, FieldView),
      BuildTestObject({ name: "Empty", value: null, type: FieldType.Text }, FieldView),
      BuildTestObject(
        { name: "Linked", value: undefined, type: FieldType.Linked, linkedId: 100 },
        FieldView,
      ),
    ];
    cipherService.getAllDecrypted.mockResolvedValue([cipher]);

    const actual = (await exportService.getExport(userId, "csv")) as ExportedVaultAsString;

    const [row] = papa.parse<Record<string, string>>(actual.data, { header: true }).data;
    expect(row.fields).toEqual("Text: value\nEmpty: \nLinked: ");
  });

  describe("zip export", () => {
    it("contains data.json", async () => {
      cipherService.getAllDecrypted.mockResolvedValue([]);
      folderService.getAllDecryptedFromState.mockResolvedValue([]);

      const exportedVault = await exportService.getExport(userId, "zip");

      expect(exportedVault.type).toBe("application/zip");
      const exportZip = exportedVault as ExportedVaultAsBlob;
      const zip = await JSZip.loadAsync(exportZip.data);
      const data = await zip.file("data.json")?.async("string");
      expect(data).toBeDefined();
    });

    it("filters out ciphers that are assigned to an org", async () => {
      // Create a cipher that is not assigned to an org
      const cipherData = new CipherData();
      cipherData.id = "mock-id";
      const cipherView = new CipherView(new Cipher(cipherData));

      // Create a cipher that is assigned to an org
      const orgCipher = new CipherData();
      orgCipher.id = "mock-from-org-id";
      orgCipher.organizationId = "mock-org-id";
      const orgCipherView = new CipherView(new Cipher(orgCipher));

      // Mock the cipher service to return both ciphers
      cipherService.getAllDecrypted.mockResolvedValue([cipherView, orgCipherView]);
      folderService.getAllDecryptedFromState.mockResolvedValue([]);

      const exportedVault = await exportService.getExport(userId, "zip");

      const zip = await JSZip.loadAsync(exportedVault.data);
      const data = await zip.file("data.json")?.async("string");
      const exportData: BitwardenJsonExport = JSON.parse(data);
      expect(exportData.items.length).toBe(1);
      expect(exportData.items[0].id).toBe("mock-id");
      expect(exportData.items[0].organizationId).toBeUndefined();
    });

    it.each([[400], [401], [404], [500]])(
      "returns skipped attachment if the http request fails (status === %n)",
      async (status) => {
        const cipherData = new CipherData();
        cipherData.id = "mock-id";
        const cipherView = new CipherView(new Cipher(cipherData));
        const attachmentView = new AttachmentView(new Attachment(new AttachmentData()));
        attachmentView.fileName = "mock-file-name";
        cipherView.attachments = [attachmentView];

        cipherService.getAllDecrypted.mockResolvedValue([cipherView]);
        folderService.getAllDecryptedFromState.mockResolvedValue([]);
        encryptService.decryptFileData.mockResolvedValue(new Uint8Array(255));

        global.fetch = jest.fn(() =>
          Promise.resolve({
            status,
          }),
        ) as any;
        global.Request = jest.fn(() => {}) as any;

        const result = await exportService.getExport(userId, "zip");
        const blobResult = result as ExportedVaultAsBlob;
        expect(blobResult.skippedAttachmentCount).toBe(1);
      },
    );

    it("returns skipped attachment if decrypting attachment fails", async () => {
      const cipherData = new CipherData();
      cipherData.id = "mock-id";
      const cipherView = new CipherView(new Cipher(cipherData));
      const attachmentView = new AttachmentView(new Attachment(new AttachmentData()));
      attachmentView.fileName = "mock-file-name";
      cipherView.attachments = [attachmentView];

      cipherService.getAllDecrypted.mockResolvedValue([cipherView]);
      folderService.getAllDecryptedFromState.mockResolvedValue([]);
      cipherService.getDecryptedAttachmentBuffer.mockRejectedValue(
        new Error("Error decrypting attachment"),
      );

      global.fetch = jest.fn(() =>
        Promise.resolve({
          status: 200,
          arrayBuffer: () => Promise.resolve(null),
        }),
      ) as any;
      global.Request = jest.fn(() => {}) as any;

      const result = await exportService.getExport(userId, "zip");
      const blobResult = result as ExportedVaultAsBlob;
      expect(blobResult.skippedAttachmentCount).toBe(1);
    });

    it("returns no skippedAttachments when all attachments succeed", async () => {
      const cipherData = new CipherData();
      cipherData.id = "mock-id";
      const cipherView = new CipherView(new Cipher(cipherData));
      const attachmentView = new AttachmentView(new Attachment(new AttachmentData()));
      attachmentView.fileName = "mock-file-name";
      cipherView.attachments = [attachmentView];

      cipherService.getAllDecrypted.mockResolvedValue([cipherView]);
      folderService.getAllDecryptedFromState.mockResolvedValue([]);
      cipherService.getDecryptedAttachmentBuffer.mockResolvedValue(new Uint8Array(255));
      global.fetch = jest.fn(() =>
        Promise.resolve({
          status: 200,
          arrayBuffer: () => Promise.resolve(new ArrayBuffer(255)),
        }),
      ) as any;
      global.Request = jest.fn(() => {}) as any;

      const result = await exportService.getExport(userId, "zip");
      const blobResult = result as ExportedVaultAsBlob;
      expect(blobResult.skippedAttachmentCount).toBeUndefined();
    });

    it("contains attachments under folders with cipher name in their name", async () => {
      const cipherData = new CipherData();
      cipherData.id = "mock-id";
      const cipherRecord: Record<CipherId, CipherData> = {
        ["mock-id" as CipherId]: cipherData,
      };
      const cipherView = new CipherView(new Cipher(cipherData));
      cipherView.name = "mock-cipher-name";
      const attachmentView = new AttachmentView(new Attachment(new AttachmentData()));
      attachmentView.fileName = "mock-file-name";
      cipherView.attachments = [attachmentView];
      cipherService.ciphers$.mockReturnValue(of(cipherRecord));
      cipherService.getAllDecrypted.mockResolvedValue([cipherView]);
      folderService.getAllDecryptedFromState.mockResolvedValue([]);
      cipherService.getDecryptedAttachmentBuffer.mockResolvedValue(new Uint8Array(255));
      global.fetch = jest.fn(() =>
        Promise.resolve({
          status: 200,
          arrayBuffer: () => Promise.resolve(new ArrayBuffer(255)),
        }),
      ) as any;
      global.Request = jest.fn(() => {}) as any;

      const exportedVault = await exportService.getExport(userId, "zip");

      expect(exportedVault.type).toBe("application/zip");
      const exportZip = exportedVault as ExportedVaultAsBlob;
      const zip = await JSZip.loadAsync(exportZip.data);
      const attachment = await zip
        .file("attachments/mock-cipher-name/mock-file-name")
        ?.async("blob");
      expect(attachment).toBeDefined();
    });

    it("contains attachments inside folders with unique names if cipher names are duplicated", async () => {
      const cipherData1 = new CipherData();
      cipherData1.id = "mock-id-1";
      const cipherData2 = new CipherData();
      cipherData2.id = "mock-id-2";
      const cipherRecord: Record<CipherId, CipherData> = {
        ["mock-id-1" as CipherId]: cipherData1,
        ["mock-id-2" as CipherId]: cipherData2,
      };
      const cipherView1 = new CipherView(new Cipher(cipherData1));
      cipherView1.name = "mock-cipher-name";
      const cipherView2 = new CipherView(new Cipher(cipherData2));
      cipherView2.name = "mock-cipher-name";
      const attachmentView1 = new AttachmentView(new Attachment(new AttachmentData()));
      attachmentView1.fileName = "mock-file-name.json";
      const attachmentView2 = new AttachmentView(new Attachment(new AttachmentData()));
      attachmentView2.fileName = "mock-file-name.json";
      cipherView1.attachments = [attachmentView1];
      cipherView2.attachments = [attachmentView2];
      cipherService.ciphers$.mockReturnValue(of(cipherRecord));
      cipherService.getAllDecrypted.mockResolvedValue([cipherView1, cipherView2]);
      folderService.getAllDecryptedFromState.mockResolvedValue([]);
      cipherService.getDecryptedAttachmentBuffer.mockResolvedValue(new Uint8Array(255));
      global.fetch = jest.fn(() =>
        Promise.resolve({
          status: 200,
          arrayBuffer: () => Promise.resolve(new ArrayBuffer(255)),
        }),
      ) as any;
      global.Request = jest.fn(() => {}) as any;

      const exportedVault = await exportService.getExport(userId, "zip");

      expect(exportedVault.type).toBe("application/zip");
      const exportZip = exportedVault as ExportedVaultAsBlob;
      const zip = await JSZip.loadAsync(exportZip.data);
      const attachment1 = await zip
        .file("attachments/mock-cipher-name/mock-file-name.json")
        ?.async("blob");
      expect(attachment1).toBeDefined();
      const attachment2 = await zip
        .file("attachments/mock-cipher-name_1/mock-file-name.json")
        ?.async("blob");
      expect(attachment2).toBeDefined();
    });

    it("contains attachments with unique names if attachment names are duplicated on a cipher", async () => {
      const cipherData1 = new CipherData();
      cipherData1.id = "mock-id-1";
      const cipherRecord: Record<CipherId, CipherData> = {
        ["mock-id-1" as CipherId]: cipherData1,
      };
      const cipherView1 = new CipherView(new Cipher(cipherData1));
      cipherView1.name = "mock-cipher-name";
      const attachmentView1 = new AttachmentView(new Attachment(new AttachmentData()));
      attachmentView1.fileName = "mock-file-name.txt";
      const attachmentView2 = new AttachmentView(new Attachment(new AttachmentData()));
      attachmentView2.fileName = "mock-file-name.txt";
      cipherView1.attachments = [attachmentView1, attachmentView2];
      cipherService.ciphers$.mockReturnValue(of(cipherRecord));
      cipherService.getAllDecrypted.mockResolvedValue([cipherView1]);
      folderService.getAllDecryptedFromState.mockResolvedValue([]);
      cipherService.getDecryptedAttachmentBuffer.mockResolvedValue(new Uint8Array(255));
      global.fetch = jest.fn(() =>
        Promise.resolve({
          status: 200,
          arrayBuffer: () => Promise.resolve(new ArrayBuffer(255)),
        }),
      ) as any;
      global.Request = jest.fn(() => {}) as any;

      const exportedVault = await exportService.getExport(userId, "zip");

      expect(exportedVault.type).toBe("application/zip");
      const exportZip = exportedVault as ExportedVaultAsBlob;
      const zip = await JSZip.loadAsync(exportZip.data);
      const attachment1 = await zip
        .file("attachments/mock-cipher-name/mock-file-name.txt")
        ?.async("blob");
      expect(attachment1).toBeDefined();
      const attachment2 = await zip
        .file("attachments/mock-cipher-name/mock-file-name_1.txt")
        ?.async("blob");
      expect(attachment2).toBeDefined();
    });

    it("does not export attachments for restricted items", async () => {
      const restrictions: RestrictedCipherType[] = [
        { cipherType: CipherType.Card, allowViewOrgIds: [] },
      ];
      restrictedSubject.next(restrictions);
      (restrictedItemTypesService.isCipherRestricted as jest.Mock).mockImplementation(
        (cipher: CipherView, restrictedTypes: RestrictedCipherType[]) =>
          restrictedTypes.some((r) => r.cipherType === cipher.type),
      );

      const restrictedCard = BuildTestObject(
        {
          id: "restricted-card-id",
          name: "shared-name",
          type: CipherType.Card,
          deletedDate: null,
          attachments: [
            BuildTestObject({ id: "card-att-id", fileName: "card.pdf" }, AttachmentView),
          ],
        },
        CipherView,
      );
      const allowedLogin = BuildTestObject(
        {
          id: "allowed-login-id",
          name: "shared-name",
          type: CipherType.Login,
          deletedDate: null,
          attachments: [
            BuildTestObject({ id: "login-att-id", fileName: "login.txt" }, AttachmentView),
          ],
        },
        CipherView,
      );

      cipherService.getAllDecrypted.mockResolvedValue([restrictedCard, allowedLogin]);
      cipherService.getDecryptedAttachmentBuffer.mockResolvedValue(new Uint8Array(16));
      fetchMock.mockResolvedValue({ status: 200 });

      const originalRequest = global.Request;
      global.Request = jest.fn() as unknown as typeof Request;
      try {
        const exportedVault = (await exportService.getExport(userId, "zip")) as ExportedVaultAsBlob;
        const zip = await JSZip.loadAsync(exportedVault.data);
        const exportData: BitwardenJsonExport = JSON.parse(
          await zip.file("data.json").async("string"),
        );

        expect(exportData.items.map((item) => item.id)).toEqual([allowedLogin.id]);
        expect(zip.file("attachments/shared-name/login.txt")).not.toBeNull();
        expect(zip.file("attachments/shared-name/card.pdf")).toBeNull();
        expect(zip.file("attachments/shared-name_1/login.txt")).toBeNull();
        expect(apiService.getAttachmentData).toHaveBeenCalledTimes(1);
        expect(apiService.getAttachmentData).toHaveBeenCalledWith(allowedLogin.id, "login-att-id");
        expect(cipherService.getAllDecrypted).toHaveBeenCalledTimes(1);
      } finally {
        global.Request = originalRequest;
      }
    });

    it("does not export attachments for trashed or organization items", async () => {
      const trashedCipher = BuildTestObject(
        {
          id: "trashed-id",
          name: "trashed-item",
          type: CipherType.Login,
          deletedDate: new Date(),
          attachments: [
            BuildTestObject({ id: "trashed-att-id", fileName: "trashed.txt" }, AttachmentView),
          ],
        },
        CipherView,
      );
      const orgCipher = BuildTestObject(
        {
          id: "org-cipher-id",
          name: "org-item",
          type: CipherType.Login,
          organizationId: "org-id",
          deletedDate: null,
          attachments: [BuildTestObject({ id: "org-att-id", fileName: "org.txt" }, AttachmentView)],
        },
        CipherView,
      );

      cipherService.getAllDecrypted.mockResolvedValue([trashedCipher, orgCipher]);

      const exportedVault = (await exportService.getExport(userId, "zip")) as ExportedVaultAsBlob;
      const zip = await JSZip.loadAsync(exportedVault.data);
      const exportData: BitwardenJsonExport = JSON.parse(
        await zip.file("data.json").async("string"),
      );

      expect(exportData.items).toEqual([]);
      expect(zip.file("attachments/trashed-item/trashed.txt")).toBeNull();
      expect(zip.file("attachments/org-item/org.txt")).toBeNull();
      expect(apiService.getAttachmentData).not.toHaveBeenCalled();
    });
  });

  it.each(["//", "\\\\", ">>", "<<", "::", '""', "||", "??", "**"])(
    "should replace disallowed characters in attachment filenames with an underscore",
    async (badString) => {
      const cipherData = new CipherData();
      cipherData.id = "mock-id-1";
      const cipherRecord: Record<CipherId, CipherData> = {
        ["mock-id-1" as CipherId]: cipherData,
      };
      const cipherView = new CipherView(new Cipher(cipherData));
      cipherView.name = "mock-cipher-name";
      const attachmentView = new AttachmentView(new Attachment(new AttachmentData()));
      attachmentView.fileName = "mock-file-na" + badString + "me.txt";
      cipherView.attachments = [attachmentView];
      cipherService.ciphers$.mockReturnValue(of(cipherRecord));
      cipherService.getAllDecrypted.mockResolvedValue([cipherView]);
      folderService.getAllDecryptedFromState.mockResolvedValue([]);
      cipherService.getDecryptedAttachmentBuffer.mockResolvedValue(new Uint8Array(255));
      global.fetch = jest.fn(() =>
        Promise.resolve({
          status: 200,
          arrayBuffer: () => Promise.resolve(new ArrayBuffer(255)),
        }),
      ) as any;
      global.Request = jest.fn(() => {}) as any;

      const exportedVault = await exportService.getExport(userId, "zip");

      expect(exportedVault.type).toBe("application/zip");
      const exportZip = exportedVault as ExportedVaultAsBlob;
      const zip = await JSZip.loadAsync(exportZip.data);
      const attachment = await zip
        .file("attachments/mock-cipher-name/mock-file-na_me.txt")
        ?.async("blob");
      expect(attachment).toBeDefined();
    },
  );

  describe("password protected export", () => {
    let exportedVault: ExportedVault;
    let exportString: string;
    let exportObject: any;
    let mac: MockProxy<EncString>;
    let data: MockProxy<EncString>;
    const password = "password";
    const salt = "salt";

    describe("export json object", () => {
      beforeEach(async () => {
        mac = mock<EncString>();
        data = mock<EncString>();

        mac.encryptedString = "mac" as EncryptedString;
        data.encryptedString = "encData" as EncryptedString;

        jest.spyOn(Utils, "fromBufferToB64").mockReturnValue(salt);
        cipherService.getAllDecrypted.mockResolvedValue(UserCipherViews.slice(0, 1));

        exportedVault = await exportService.getPasswordProtectedExport(userId, password);
        exportString = exportedVault.data;
        exportObject = JSON.parse(exportString);
      });

      it("specifies it is encrypted", () => {
        expect(exportObject.encrypted).toBe(true);
      });

      it("specifies it's password protected", () => {
        expect(exportObject.passwordProtected).toBe(true);
      });

      it("specifies salt", () => {
        expect(exportObject.salt).toEqual("salt");
      });

      it("specifies kdfIterations", () => {
        expect(exportObject.kdfIterations).toEqual(PBKDF2KdfConfig.ITERATIONS.defaultValue);
      });

      it("has kdfType", () => {
        expect(exportObject.kdfType).toEqual(KdfType.PBKDF2_SHA256);
      });

      it("has a mac property", async () => {
        encryptService.encryptString.mockResolvedValue(mac);
        exportedVault = await exportService.getPasswordProtectedExport(userId, password);
        exportString = exportedVault.data;
        exportObject = JSON.parse(exportString);

        expect(exportObject.encKeyValidation_DO_NOT_EDIT).toEqual(mac.encryptedString);
      });

      it("has data property", async () => {
        encryptService.encryptString.mockResolvedValue(data);
        exportedVault = await exportService.getPasswordProtectedExport(userId, password);
        exportString = exportedVault.data;
        exportObject = JSON.parse(exportString);

        expect(exportObject.data).toEqual(data.encryptedString);
      });

      it("encrypts the data property", async () => {
        const unEncryptedExportVault = await exportService.getExport(userId);

        const unEncryptedExportString = unEncryptedExportVault.data;
        expect(exportObject.data).not.toEqual(unEncryptedExportString);
      });
    });
  });

  it("exported unencrypted object contains folders", async () => {
    cipherService.getAllDecrypted.mockResolvedValue(UserCipherViews.slice(0, 1));
    folderService.folderViews$.mockReturnValue(of(UserFolderViews));

    const actual = await exportService.getExport(userId, "json");

    expect(typeof actual.data).toBe("string");
    const exportedData = actual as ExportedVaultAsString;
    expectEqualFolderViews(UserFolderViews, exportedData.data);
  });

  it("exported encrypted json contains folders", async () => {
    cipherService.getAll.mockResolvedValue(UserCipherDomains.slice(0, 1));
    folderService.folders$.mockReturnValue(of(UserFolders));

    const actual = await exportService.getExport(userId, "encrypted_json");

    expect(typeof actual.data).toBe("string");
    const exportedData = actual as ExportedVaultAsString;
    expectEqualFolders(UserFolders, exportedData.data);
  });

  it("does not export the key property in unencrypted exports", async () => {
    // Create a cipher with a key property
    const cipherWithKey = generateCipherView(false);
    (cipherWithKey as any).key = "shouldBeDeleted";
    cipherService.getAllDecrypted.mockResolvedValue([cipherWithKey]);

    const actual = await exportService.getExport(userId, "json");
    expect(typeof actual.data).toBe("string");
    const exportedData = actual as ExportedVaultAsString;
    const parsed = JSON.parse(exportedData.data);
    expect(parsed.items.length).toBe(1);
    expect(parsed.items[0].key).toBeUndefined();
  });
});

export class FolderResponse {
  id: string = null;
  name: string = null;
}
