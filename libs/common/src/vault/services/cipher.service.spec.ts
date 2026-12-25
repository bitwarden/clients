import { mock } from "jest-mock-extended";
import { BehaviorSubject, Observable, Subscription, firstValueFrom, of, throwError } from "rxjs";

// This import has been flagged as unallowed for this class. It may be involved in a circular dependency loop.
// eslint-disable-next-line no-restricted-imports
import { CipherDecryptionKeys, KeyService } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import {
  EncArrayBuffer,
  EncryptService,
  EncString,
  LegacyCompatKeyService,
  SymmetricCryptoKey,
} from "@bitwarden/legacy-crypto";
import { Measurement } from "@bitwarden/logging";
import { CipherListView } from "@bitwarden/sdk-internal";

import { FakeAccountService, mockAccountServiceWith } from "../../../spec/fake-account-service";
import { FakeSingleUserState } from "../../../spec/fake-state";
import { FakeStateProvider } from "../../../spec/fake-state-provider";
import { makeStaticByteArray, makeSymmetricCryptoKey } from "../../../spec/utils";
import { ApiService } from "../../abstractions/api.service";
import { AutofillSettingsService } from "../../autofill/services/autofill-settings.service";
import { DomainSettingsService } from "../../autofill/services/domain-settings.service";
import { UriMatchStrategy } from "../../models/domain/domain-service";
import { ConfigService } from "../../platform/abstractions/config/config.service";
import { I18nService } from "../../platform/abstractions/i18n.service";
import { LogService } from "../../platform/abstractions/log.service";
import { FileUploadType } from "../../platform/enums";
import { Utils } from "../../platform/misc/utils";
import { ContainerService } from "../../platform/services/container.service";
import { CipherId, UserId, OrganizationId, CollectionId } from "../../types/guid";
import { OrgKey, UserKey } from "../../types/key";
import { CipherEncryptionService } from "../abstractions/cipher-encryption.service";
import { CipherSdkService } from "../abstractions/cipher-sdk.service";
import { EncryptionContext, RestrictedCipherWriteError } from "../abstractions/cipher.service";
import { CipherFileUploadService } from "../abstractions/file-upload/cipher-file-upload.service";
import { FieldType } from "../enums";
import { CipherRepromptType } from "../enums/cipher-reprompt-type";
import { CipherType } from "../enums/cipher-type";
import { CipherPermissionsApi } from "../models/api/cipher-permissions.api";
import { CipherData } from "../models/data/cipher.data";
import { LocalData } from "../models/data/local.data";
import { Cipher } from "../models/domain/cipher";
import { AttachmentView } from "../models/view/attachment.view";
import { CipherView } from "../models/view/cipher.view";
import { LoginUriView } from "../models/view/login-uri.view";
import { LoginView } from "../models/view/login.view";

import { CipherService, CLEARED_VIEWS_RECOVERY_MS } from "./cipher.service";
import { ENCRYPTED_CIPHERS, LOCAL_DATA_KEY } from "./key-state/ciphers.state";

const ENCRYPTED_TEXT = "This data has been encrypted";
function encryptText(clearText: string | Uint8Array) {
  return Promise.resolve(new EncString(`${clearText} has been encrypted`));
}
const ENCRYPTED_BYTES = mock<EncArrayBuffer>();

const cipherData: CipherData = {
  id: "5ff8c0b2-1d3e-4f8c-9b2d-1d3e4f8c0b22" as CipherId,
  organizationId: "4ff8c0b2-1d3e-4f8c-9b2d-1d3e4f8c0b21" as OrganizationId,
  folderId: "6ff8c0b2-1d3e-4f8c-9b2d-1d3e4f8c0b23",
  edit: true,
  viewPassword: true,
  organizationUseTotp: true,
  favorite: false,
  revisionDate: "2022-01-31T12:00:00.000Z",
  type: CipherType.Login,
  name: "EncryptedString",
  notes: "EncryptedString",
  creationDate: "2022-01-01T12:00:00.000Z",
  deletedDate: null,
  permissions: new CipherPermissionsApi(),
  key: "EncKey",
  archivedDate: null,
  reprompt: CipherRepromptType.None,
  login: {
    uris: [
      { uri: "EncryptedString", uriChecksum: "EncryptedString", match: UriMatchStrategy.Domain },
    ],
    username: "EncryptedString",
    password: "EncryptedString",
    passwordRevisionDate: "2022-01-31T12:00:00.000Z",
    totp: "EncryptedString",
    autofillOnPageLoad: false,
  },
  passwordHistory: [{ password: "EncryptedString", lastUsedDate: "2022-01-31T12:00:00.000Z" }],
  attachments: [
    { id: "a1", url: "url", size: "1100", sizeName: "1.1 KB", fileName: "file", key: "EncKey" },
    { id: "a2", url: "url", size: "1100", sizeName: "1.1 KB", fileName: "file", key: "EncKey" },
  ],
  fields: [
    { name: "EncryptedString", value: "EncryptedString", type: FieldType.Text, linkedId: null },
    { name: "EncryptedString", value: "EncryptedString", type: FieldType.Hidden, linkedId: null },
  ],
};
const mockUserId = Utils.newGuid() as UserId;
let accountService: FakeAccountService;

describe("Cipher Service", () => {
  const keyService = mock<KeyService>();
  const legacyCompatKeyService = mock<LegacyCompatKeyService>();
  const autofillSettingsService = mock<AutofillSettingsService>();
  const domainSettingsService = mock<DomainSettingsService>();
  const apiService = mock<ApiService>();
  const cipherFileUploadService = mock<CipherFileUploadService>();
  const i18nService = mock<I18nService>();
  const encryptService = mock<EncryptService>();
  const configService = mock<ConfigService>();
  accountService = mockAccountServiceWith(mockUserId);
  const logService = mock<LogService>({ startMeasurement: () => mock<Measurement>() });
  const stateProvider = new FakeStateProvider(accountService);
  const cipherEncryptionService = mock<CipherEncryptionService>();
  const cipherSdkService = mock<CipherSdkService>();

  const userId = "TestUserId" as UserId;
  const orgId = "4ff8c0b2-1d3e-4f8c-9b2d-1d3e4f8c0b21" as OrganizationId;

  let cipherService: CipherService;
  let encryptionContext: EncryptionContext;

  beforeEach(() => {
    encryptService.encryptFileData.mockReturnValue(Promise.resolve(ENCRYPTED_BYTES));
    encryptService.encryptString.mockReturnValue(Promise.resolve(new EncString(ENCRYPTED_TEXT)));
    keyService.orgKeys$.mockReturnValue(of({ [orgId]: makeSymmetricCryptoKey(32) as OrgKey }));
    keyService.userKey$.mockReturnValue(of(makeSymmetricCryptoKey(64) as UserKey));

    // Mock i18nService collator
    i18nService.collator = {
      compare: jest.fn().mockImplementation((a: string, b: string) => a.localeCompare(b)),
      resolvedOptions: jest.fn().mockReturnValue({}),
    } as any;

    (window as any).bitwardenContainerService = new ContainerService(
      keyService,
      encryptService,
      legacyCompatKeyService,
    );

    cipherService = new CipherService(
      keyService,
      legacyCompatKeyService,
      domainSettingsService,
      apiService,
      i18nService,
      autofillSettingsService,
      encryptService,
      cipherFileUploadService,
      configService,
      stateProvider,
      accountService,
      logService,
      cipherEncryptionService,
      cipherSdkService,
    );

    encryptionContext = { cipher: new Cipher(cipherData), encryptedFor: userId };
  });

  afterEach(() => {
    jest.resetAllMocks();
  });

  describe("saveAttachmentRawWithServer()", () => {
    it("routes through SDK createAttachment + uploadPrepared (non-admin)", async () => {
      const fileName = "filename";
      const fileData = new Uint8Array(10);
      const testCipher = new Cipher(cipherData);

      legacyCompatKeyService.makeDataEncKey.mockResolvedValue([
        new SymmetricCryptoKey(new Uint8Array(32)),
        new EncString("2.encryptedKey"),
      ] as any);
      encryptService.encryptString.mockResolvedValue(new EncString("2.encryptedFileName"));
      encryptService.encryptFileData.mockResolvedValue({ buffer: new Uint8Array(10) } as any);

      cipherSdkService.createAttachment.mockResolvedValue({
        attachmentId: "newatt",
        uploadUrl: "https://example.com/upload",
        fileUploadType: "Direct",
        cipher: undefined,
      } as any);
      cipherFileUploadService.uploadPrepared.mockResolvedValue(undefined);

      const getSpy = jest.spyOn(cipherService, "get").mockResolvedValue(testCipher);

      await cipherService.saveAttachmentRawWithServer(testCipher, fileName, fileData, userId);

      expect(cipherSdkService.createAttachment).toHaveBeenCalledWith(
        testCipher.id,
        expect.objectContaining({
          lastKnownRevisionDate: testCipher.revisionDate.toISOString(),
        }),
        userId,
        false,
      );
      expect(cipherFileUploadService.uploadPrepared).toHaveBeenCalledWith(
        testCipher.id,
        "newatt",
        "https://example.com/upload",
        FileUploadType.Direct,
        expect.any(EncString),
        expect.anything(),
        userId,
        false,
        undefined,
      );
      expect(getSpy).toHaveBeenCalledWith(testCipher.id, userId);
    });

    it("returns SDK-provided cipher and skips state fetch when admin", async () => {
      const fileName = "filename";
      const fileData = new Uint8Array(10);
      const testCipher = new Cipher(cipherData);

      legacyCompatKeyService.makeDataEncKey.mockResolvedValue([
        new SymmetricCryptoKey(new Uint8Array(32)),
        new EncString("2.encryptedKey"),
      ] as any);
      encryptService.encryptString.mockResolvedValue(new EncString("2.encryptedFileName"));
      encryptService.encryptFileData.mockResolvedValue({ buffer: new Uint8Array(10) } as any);

      const sdkCipher = { id: testCipher.id } as any;
      const fromSdkSpy = jest
        .spyOn(Cipher, "fromSdkCipher")
        .mockReturnValue(new Cipher(cipherData));

      cipherSdkService.createAttachment.mockResolvedValue({
        attachmentId: "newatt",
        uploadUrl: "https://example.com/upload",
        fileUploadType: "Azure",
        cipher: sdkCipher,
      } as any);
      cipherFileUploadService.uploadPrepared.mockResolvedValue(undefined);

      const getSpy = jest.spyOn(cipherService, "get");

      await cipherService.saveAttachmentRawWithServer(testCipher, fileName, fileData, userId, true);

      expect(cipherSdkService.createAttachment).toHaveBeenCalledWith(
        testCipher.id,
        expect.not.objectContaining({ asAdmin: expect.anything() }),
        userId,
        true,
      );
      expect(cipherFileUploadService.uploadPrepared).toHaveBeenCalledWith(
        testCipher.id,
        "newatt",
        "https://example.com/upload",
        FileUploadType.Azure,
        expect.any(EncString),
        expect.anything(),
        userId,
        true,
        undefined,
      );
      expect(fromSdkSpy).toHaveBeenCalledWith(sdkCipher);
      expect(getSpy).not.toHaveBeenCalled();
    });
  });

  describe("createWithServer()", () => {
    beforeEach(() => {
      jest.spyOn(cipherService, "encrypt").mockResolvedValue(encryptionContext);
      jest.spyOn(cipherService, "decrypt").mockImplementation(async (cipher) => {
        return new CipherView(cipher);
      });
    });

    it("should delegate to cipherSdkService", async () => {
      const cipherView = new CipherView(encryptionContext.cipher);
      const expectedResult = new CipherView(encryptionContext.cipher);

      const cipherSdkServiceSpy = jest
        .spyOn(cipherSdkService, "createWithServer")
        .mockResolvedValue(expectedResult);

      const clearCacheSpy = jest.spyOn(cipherService, "clearCache");

      const result = await cipherService.createWithServer(cipherView, userId);

      expect(cipherSdkServiceSpy).toHaveBeenCalledWith(cipherView, userId, undefined);
      expect(clearCacheSpy).toHaveBeenCalledWith(userId);
      expect(result).toBeInstanceOf(CipherView);
    });
  });

  describe("updateWithServer()", () => {
    beforeEach(() => {
      jest.spyOn(cipherService, "encrypt").mockResolvedValue(encryptionContext);
      jest.spyOn(cipherService, "decrypt").mockImplementation(async (cipher) => {
        return new CipherView(cipher);
      });
      jest.spyOn(cipherService, "upsert").mockResolvedValue({
        [cipherData.id as CipherId]: cipherData,
      });
    });

    it("should delegate to cipherSdkService", async () => {
      const testCipher = new Cipher(cipherData);
      const cipherView = new CipherView(testCipher);
      const expectedResult = new CipherView(testCipher);

      const cipherSdkServiceSpy = jest
        .spyOn(cipherSdkService, "updateWithServer")
        .mockResolvedValue(expectedResult);

      const clearCacheSpy = jest.spyOn(cipherService, "clearCache");

      const result = await cipherService.updateWithServer(cipherView, userId);

      expect(cipherSdkServiceSpy).toHaveBeenCalledWith(cipherView, userId, undefined, undefined);
      expect(clearCacheSpy).toHaveBeenCalledWith(userId);
      expect(result).toBeInstanceOf(CipherView);
    });

    it("should delegate to cipherSdkService with orgAdmin", async () => {
      const testCipher = new Cipher(cipherData);
      const cipherView = new CipherView(testCipher);
      const originalCipherView = new CipherView(testCipher);
      const expectedResult = new CipherView(testCipher);

      const cipherSdkServiceSpy = jest
        .spyOn(cipherSdkService, "updateWithServer")
        .mockResolvedValue(expectedResult);

      const clearCacheSpy = jest.spyOn(cipherService, "clearCache");

      const result = await cipherService.updateWithServer(
        cipherView,
        userId,
        originalCipherView,
        true,
      );

      expect(cipherSdkServiceSpy).toHaveBeenCalledWith(
        cipherView,
        userId,
        originalCipherView,
        true,
      );
      expect(clearCacheSpy).toHaveBeenCalledWith(userId);
      expect(result).toBeInstanceOf(CipherView);
    });
  });

  describe("failed server write", () => {
    it("decrypts full views again so item views do not stay blank", async () => {
      stateProvider.singleUser
        .getFake(mockUserId, ENCRYPTED_CIPHERS)
        .nextState({ [cipherData.id]: cipherData } as Record<CipherId, CipherData>);
      keyService.cipherDecryptionKeys$.mockReturnValue(of({} as CipherDecryptionKeys));
      const view = new CipherView(encryptionContext.cipher);
      view.id = cipherData.id;
      const decryptAll = jest
        .spyOn(cipherService as any, "getAllDecryptedIncludingRestricted")
        .mockResolvedValue([view]);
      await cipherService.getAllDecryptedForIdsIncludingRestricted(mockUserId, [view.id]);
      cipherSdkService.updateWithServer.mockRejectedValue(new Error("server error"));

      await expect(
        cipherService.updateWithServer(view, mockUserId, undefined, true),
      ).rejects.toThrow("server error");

      // Without a fresh decrypt this lookup never resolves.
      await expect(
        cipherService.getAllDecryptedForIdsIncludingRestricted(mockUserId, [view.id]),
      ).resolves.toEqual([view]);
      expect(decryptAll).toHaveBeenCalledTimes(2);
    });

    it("does not decrypt again after a successful server write", async () => {
      const redecrypt = jest.spyOn((cipherService as any).redecryptCipherViewsForUser$, "next");
      cipherSdkService.deleteWithServer.mockResolvedValue(undefined);

      await cipherService.deleteWithServer("id", mockUserId);

      expect(redecrypt).not.toHaveBeenCalled();
    });
  });

  describe("encrypt", () => {
    let cipherView: CipherView;

    beforeEach(() => {
      cipherView = new CipherView();
      cipherView.type = CipherType.Login;

      encryptService.unwrapSymmetricKey.mockResolvedValue(
        new SymmetricCryptoKey(makeStaticByteArray(64)),
      );
      configService.checkServerMeetsVersionRequirement$.mockReturnValue(of(true));
      encryptService.encryptString.mockImplementation(encryptText);
      encryptService.wrapSymmetricKey.mockResolvedValue(new EncString("Re-encrypted Cipher Key"));

      jest.spyOn(cipherService as any, "getAutofillOnPageLoadDefault").mockResolvedValue(true);

      cipherEncryptionService.encrypt.mockResolvedValue(encryptionContext);
    });

    it("should call encrypt method of CipherEncryptionService", async () => {
      cipherEncryptionService.encrypt.mockResolvedValue(encryptionContext);

      const result = await cipherService.encrypt(cipherView, userId);

      expect(result).toEqual(encryptionContext);
      expect(cipherEncryptionService.encrypt).toHaveBeenCalledWith(cipherView, userId);
    });

    it("should return the encrypting user id", async () => {
      keyService.getOrgKey.mockReturnValue(
        Promise.resolve<any>(new SymmetricCryptoKey(new Uint8Array(32)) as OrgKey),
      );

      const { encryptedFor } = await cipherService.encrypt(cipherView, userId);
      expect(encryptedFor).toEqual(userId);
    });
  });

  describe("decrypt", () => {
    it("should call decrypt method of CipherEncryptionService", async () => {
      cipherEncryptionService.decrypt.mockResolvedValue(new CipherView(encryptionContext.cipher));

      const result = await cipherService.decrypt(encryptionContext.cipher, userId);

      expect(result).toEqual(new CipherView(encryptionContext.cipher));
      expect(cipherEncryptionService.decrypt).toHaveBeenCalledWith(
        encryptionContext.cipher,
        userId,
      );
    });
  });

  describe("cipherView$", () => {
    let cipher1: CipherView;
    let cipher2: CipherView;

    beforeEach(() => {
      cipher1 = new CipherView(encryptionContext.cipher);
      cipher1.id = "cipher-1" as CipherId;
      cipher2 = new CipherView(encryptionContext.cipher);
      cipher2.id = "cipher-2" as CipherId;

      jest
        .spyOn(cipherService, "cipherViews$")
        .mockReturnValue(of([cipher1, cipher2]) as Observable<CipherView[]>);
    });

    it("emits the decrypted cipher matching the given id", async () => {
      const result = await firstValueFrom(
        cipherService.cipherView$(mockUserId, "cipher-2" as CipherId),
      );

      expect(result).toBe(cipher2);
    });

    it("emits undefined when no cipher matches the given id", async () => {
      const result = await firstValueFrom(
        cipherService.cipherView$(mockUserId, "missing" as CipherId),
      );

      expect(result).toBeUndefined();
    });

    it("does not emit while cipherViews$ is null", async () => {
      (cipherService.cipherViews$ as jest.Mock).mockReturnValue(
        of(null) as unknown as Observable<CipherView[]>,
      );

      const emitted = jest.fn();
      const subscription = cipherService
        .cipherView$(mockUserId, "cipher-1" as CipherId)
        .subscribe(emitted);

      expect(emitted).not.toHaveBeenCalled();
      subscription.unsubscribe();
    });
  });

  describe("restricted cipher filtering", () => {
    let normal: CipherView;
    let partial: CipherView;

    beforeEach(() => {
      normal = new CipherView(encryptionContext.cipher);
      normal.id = "normal" as CipherId;
      normal.partial = false;

      partial = new CipherView(encryptionContext.cipher);
      partial.id = "partial" as CipherId;
      partial.partial = true;

      (cipherService as any).cipherViewsIncludingRestricted$ = jest
        .fn()
        .mockReturnValue(of([normal, partial]));
    });

    it("cipherViews$ excludes restricted ciphers", async () => {
      const result = await firstValueFrom(cipherService.cipherViews$(mockUserId));

      expect(result).toEqual([normal]);
    });

    it("cipherViews$ passes a null (decryption-in-progress) emission through unchanged", async () => {
      (cipherService as any).cipherViewsIncludingRestricted$ = jest.fn().mockReturnValue(of(null));

      const result = await firstValueFrom(cipherService.cipherViews$(mockUserId));

      expect(result).toBeNull();
    });

    describe("list views", () => {
      const normalListView = { id: "normal", partial: false } as unknown as CipherListView;
      const partialListView = { id: "partial", partial: true } as unknown as CipherListView;

      beforeEach(() => {
        stateProvider.singleUser
          .getFake(mockUserId, ENCRYPTED_CIPHERS)
          .nextState({ [cipherData.id]: cipherData } as Record<CipherId, CipherData>);
        keyService.cipherDecryptionKeys$.mockReturnValue(of({} as CipherDecryptionKeys));
        jest
          .spyOn(cipherService as any, "decryptCiphersWithSdk")
          .mockResolvedValue([[normalListView, partialListView], []]);
      });

      it("cipherListViews$ excludes restricted ciphers", async () => {
        const result = await firstValueFrom(cipherService.cipherListViews$(mockUserId));

        expect(result).toEqual([normalListView]);
      });

      it("cipherListViewsIncludingRestricted$ retains restricted ciphers", async () => {
        const result = await firstValueFrom(
          cipherService.cipherListViewsIncludingRestricted$(mockUserId),
        );

        expect(result).toEqual([normalListView, partialListView]);
      });

      it("attaches localData to list views without decrypting again when it changes", async () => {
        const emitted: CipherListView[][] = [];
        const subscription = cipherService
          .cipherListViewsIncludingRestricted$(mockUserId)
          .subscribe((views) => emitted.push(views as CipherListView[]));
        await new Promise((resolve) => setTimeout(resolve));

        const lastUsedDate = Date.now();
        stateProvider.singleUser
          .getFake(mockUserId, LOCAL_DATA_KEY)
          .nextState({ normal: { lastUsedDate } } as unknown as Record<CipherId, LocalData>);
        await new Promise((resolve) => setTimeout(resolve));

        expect(cipherService["decryptCiphersWithSdk"]).toHaveBeenCalledTimes(1);
        expect(emitted).toHaveLength(2);
        expect(emitted.at(-1)?.[0].localData?.lastUsedDate).toBe(
          new Date(lastUsedDate).toISOString(),
        );
        stateProvider.singleUser.getFake(mockUserId, LOCAL_DATA_KEY).nextState({});
        subscription.unsubscribe();
      });

      it("leaves list views without localData untouched", async () => {
        stateProvider.singleUser
          .getFake(mockUserId, LOCAL_DATA_KEY)
          .nextState({ other: { lastUsedDate: Date.now() } } as unknown as Record<
            CipherId,
            LocalData
          >);

        const result = await firstValueFrom(
          cipherService.cipherListViewsIncludingRestricted$(mockUserId),
        );

        expect(result[0]).toBe(normalListView);
        stateProvider.singleUser.getFake(mockUserId, LOCAL_DATA_KEY).nextState({});
      });

      it("keeps emitting list views after a decrypt fails as a whole", async () => {
        // E.g. the vault locks mid-decrypt and `userClient$` completes without a client.
        jest
          .spyOn(cipherService as any, "decryptCiphersWithSdk")
          .mockRejectedValueOnce(new Error("UserNotLoggedInError"))
          .mockResolvedValue([[normalListView], []]);

        // Long-lived subscriber, like the background's ListViewsAnnouncerService.
        const emitted: unknown[] = [];
        const subscription = cipherService
          .cipherListViewsIncludingRestricted$(mockUserId)
          .subscribe({
            next: (views) => emitted.push(views),
            error: () => emitted.push("errored"),
          });
        await new Promise((resolve) => setTimeout(resolve));

        // Unlock or the next sync writes the ciphers again.
        stateProvider.singleUser
          .getFake(mockUserId, ENCRYPTED_CIPHERS)
          .nextState({ [cipherData.id]: cipherData } as Record<CipherId, CipherData>);
        await new Promise((resolve) => setTimeout(resolve));

        // `null` reads as "not available", like after a cache clear; the CLI falls back on it.
        expect(emitted).toEqual([null, [normalListView]]);
        expect(logService.error).toHaveBeenCalled();
        subscription.unsubscribe();
      });

      it("keeps list views decrypted after a cache clear that finishes late", async () => {
        const emitted: unknown[] = [];
        const subscription = cipherService
          .cipherListViewsIncludingRestricted$(mockUserId)
          .subscribe((views) => emitted.push(views));
        await new Promise((resolve) => setTimeout(resolve));

        // Clearing writes state first, which is slow while the background is busy decrypting.
        let finishStateClear!: () => void;
        jest
          .spyOn(cipherService as any, "clearDecryptedCiphersState")
          .mockReturnValue(new Promise<void>((resolve) => (finishStateClear = resolve)));
        const clearing = cipherService.clearCache(mockUserId);

        // A decrypt of the latest ciphers completes while the clear is still running.
        stateProvider.singleUser
          .getFake(mockUserId, ENCRYPTED_CIPHERS)
          .nextState({ [cipherData.id]: cipherData } as Record<CipherId, CipherData>);
        await new Promise((resolve) => setTimeout(resolve));
        finishStateClear();
        await clearing;

        expect(emitted.at(-1)).toEqual([normalListView, partialListView]);
        subscription.unsubscribe();
      });

      it("decrypts list views again after a failed server write", async () => {
        const emitted: unknown[] = [];
        const subscription = cipherService
          .cipherListViewsIncludingRestricted$(mockUserId)
          .subscribe((views) => emitted.push(views));
        await new Promise((resolve) => setTimeout(resolve));
        cipherSdkService.deleteWithServer.mockRejectedValue(new Error("server error"));

        await expect(cipherService.deleteWithServer("id", mockUserId)).rejects.toThrow();
        await new Promise((resolve) => setTimeout(resolve));

        expect(emitted).toEqual([
          [normalListView, partialListView],
          null,
          [normalListView, partialListView],
        ]);
        subscription.unsubscribe();
      });

      // Lock clears the cache before the keys stream reports the lock.
      it("keeps list views cleared after a clear that is not part of a write", async () => {
        const emitted: unknown[] = [];
        const subscription = cipherService
          .cipherListViewsIncludingRestricted$(mockUserId)
          .subscribe((views) => emitted.push(views));
        await new Promise((resolve) => setTimeout(resolve));
        expect(emitted.at(-1)).toEqual([normalListView, partialListView]);

        await cipherService.clearCache(mockUserId);
        await new Promise((resolve) => setTimeout(resolve));

        expect(emitted.at(-1)).toBeNull();
        expect(cipherService["decryptCiphersWithSdk"]).toHaveBeenCalledTimes(1);
        subscription.unsubscribe();
      });
    });

    it("getAllDecrypted excludes restricted ciphers (all imperative consumers: export, reports, autofill, CLI...)", async () => {
      jest
        .spyOn(cipherService as any, "getAllDecryptedIncludingRestricted")
        .mockResolvedValue([normal, partial]);

      const result = await cipherService.getAllDecrypted(mockUserId);

      expect(result).toEqual([normal]);
    });

    it("getAllDecryptedCiphersOfType excludes restricted ciphers (autofill card/identity suggestions)", async () => {
      const card = { type: { card: {} } };
      (cipherService as any).cipherListViewsIncludingRestricted$ = jest.fn().mockReturnValue(
        of([
          { ...card, id: "card-normal", partial: false },
          { ...card, id: "card-partial", partial: true },
          { type: { login: {} }, id: "login", partial: false },
        ]),
      );
      const normalCard = new CipherView(encryptionContext.cipher);
      const decryptIds = jest
        .spyOn(cipherService as any, "decryptIds")
        .mockResolvedValue([normalCard]);

      const result = await (cipherService as any).getAllDecryptedCiphersOfType(
        [CipherType.Card],
        mockUserId,
      );

      // Only the matching, non-partial cipher is fully decrypted.
      expect(decryptIds).toHaveBeenCalledWith(mockUserId, ["card-normal"]);
      expect(result).toEqual([normalCard]);
    });

    describe("filterCiphersForUrl", () => {
      const url = "https://example.com/login";

      const login = (restricted: boolean) => {
        const view = new CipherView();
        view.id = "login" as CipherId;
        view.type = CipherType.Login;
        view.login = new LoginView();
        const uri = new LoginUriView();
        uri.uri = "https://example.com";
        view.login.uris = [uri];
        view.partial = restricted;
        return view;
      };

      beforeEach(() => {
        domainSettingsService.getUrlEquivalentDomains.mockReturnValue(of(new Set<string>()));
      });

      it("excludes a restricted login with a matching URI", async () => {
        const result = await cipherService.filterCiphersForUrl(
          [login(true)],
          url,
          undefined,
          UriMatchStrategy.Domain,
        );

        expect(result).toEqual([]);
      });

      it("matches the same login when it is not restricted", async () => {
        const view = login(false);

        const result = await cipherService.filterCiphersForUrl(
          [view],
          url,
          undefined,
          UriMatchStrategy.Domain,
        );

        expect(result).toEqual([view]);
      });
    });
  });

  describe("updateWithServer() routing", () => {
    const cipherId = cipherData.id as CipherId;
    const restrictedData = { ...cipherData, partialData: "{}" } as CipherData;
    const sdkResult = new CipherView();

    /** A decrypted view of the cipher: the request, the stored copy, or a supplied original. */
    const view = (overrides: Partial<CipherView> = {}): CipherView =>
      Object.assign(new CipherView(), {
        id: cipherId,
        type: CipherType.Login,
        name: "name",
        login: new LoginView(),
        edit: true,
        favorite: false,
        ...overrides,
      });

    const store = (data: CipherData) =>
      stateProvider.singleUser.getFake(userId, ENCRYPTED_CIPHERS).nextState({ [cipherId]: data });

    const expectNoSdkWrite = () => {
      expect(cipherSdkService.updateWithServer).not.toHaveBeenCalled();
      expect(cipherSdkService.updateUserFieldsWithServer).not.toHaveBeenCalled();
      expect(cipherSdkService.updateWithRevealedOriginal).not.toHaveBeenCalled();
    };

    beforeEach(() => {
      cipherSdkService.updateWithServer.mockResolvedValue(sdkResult);
      cipherSdkService.updateUserFieldsWithServer.mockResolvedValue(sdkResult);
      cipherSdkService.updateWithRevealedOriginal.mockResolvedValue(sdkResult);
      // The stored copy of a restricted cipher decrypts to a restricted view.
      jest.spyOn(cipherService, "decrypt").mockImplementation(async () => view({ partial: true }));
    });

    it("keeps the admin path for an admin edit, restricted or not (row 0)", async () => {
      store(restrictedData);
      const request = view({ partial: true, name: "changed" });
      const original = view();

      await cipherService.updateWithServer(request, userId, original, true);

      expect(cipherSdkService.updateWithServer).toHaveBeenCalledWith(
        request,
        userId,
        original,
        true,
      );
    });

    it("saves user fields of a restricted view when only they changed (row 1)", async () => {
      store(restrictedData);
      const request = view({ partial: true, favorite: true, folderId: cipherData.folderId });
      const clearCacheSpy = jest.spyOn(cipherService, "clearCache");

      const result = await cipherService.updateWithServer(request, userId);

      expect(cipherSdkService.updateUserFieldsWithServer).toHaveBeenCalledWith(request, userId);
      expect(clearCacheSpy).toHaveBeenCalledWith(userId);
      expect(cipherSdkService.updateWithServer).not.toHaveBeenCalled();
      expect(result).toBe(sdkResult);
    });

    it("refuses any other change to a restricted view, with no network call (row 1)", async () => {
      store(restrictedData);

      await expect(
        cipherService.updateWithServer(view({ partial: true, name: "changed" }), userId),
      ).rejects.toThrow(RestrictedCipherWriteError);

      expectNoSdkWrite();
    });

    it("refuses a restricted view with no stored copy to compare against (row 1)", async () => {
      stateProvider.singleUser.getFake(userId, ENCRYPTED_CIPHERS).nextState({});

      await expect(
        cipherService.updateWithServer(view({ partial: true, favorite: true }), userId),
      ).rejects.toThrow(RestrictedCipherWriteError);

      expectNoSdkWrite();
    });

    it("saves user fields when the user cannot edit the item (row 2)", async () => {
      store(cipherData);
      const request = view({ edit: false, favorite: true });

      await cipherService.updateWithServer(request, userId);

      expect(cipherSdkService.updateUserFieldsWithServer).toHaveBeenCalledWith(request, userId);
      expect(cipherSdkService.updateWithServer).not.toHaveBeenCalled();
    });

    it.each([
      ["favorite", { favorite: true }],
      ["folder", { folderId: "3b1c9d2e-7f4a-4e6b-8c5d-2a9f0e1b7c64" }],
      ["favorite and folder", { favorite: true, folderId: "3b1c9d2e-7f4a-4e6b-8c5d-2a9f0e1b7c64" }],
    ])("saves user fields when an editor changes only %s (row 2)", async (_, change) => {
      store(cipherData);
      jest.spyOn(cipherService, "decrypt").mockImplementation(async () => view());
      const request = view(change);

      await cipherService.updateWithServer(request, userId);

      expect(cipherSdkService.updateUserFieldsWithServer).toHaveBeenCalledWith(request, userId);
      expect(cipherSdkService.updateWithServer).not.toHaveBeenCalled();
    });

    it("treats a null value and an absent one as unchanged for an editor (row 2)", async () => {
      store(cipherData);
      jest
        .spyOn(cipherService, "decrypt")
        .mockImplementation(async () => view({ notes: undefined }));
      const request = view({ favorite: true, notes: null });

      await cipherService.updateWithServer(request, userId);

      expect(cipherSdkService.updateUserFieldsWithServer).toHaveBeenCalledWith(request, userId);
      expect(cipherSdkService.updateWithServer).not.toHaveBeenCalled();
    });

    it("edits the item when an editor sets an absent value to empty (row 3)", async () => {
      store(cipherData);
      jest
        .spyOn(cipherService, "decrypt")
        .mockImplementation(async () => view({ notes: undefined }));
      const request = view({ favorite: true, notes: "" });

      await cipherService.updateWithServer(request, userId);

      expect(cipherSdkService.updateWithServer).toHaveBeenCalled();
      expect(cipherSdkService.updateUserFieldsWithServer).not.toHaveBeenCalled();
    });

    it("edits the item when an editor changes item data with user fields (row 3)", async () => {
      store(cipherData);
      jest.spyOn(cipherService, "decrypt").mockImplementation(async () => view());
      const request = view({ favorite: true, name: "changed" });

      await cipherService.updateWithServer(request, userId);

      expect(cipherSdkService.updateWithServer).toHaveBeenCalledWith(
        request,
        userId,
        undefined,
        undefined,
      );
      expect(cipherSdkService.updateUserFieldsWithServer).not.toHaveBeenCalled();
    });

    it("edits the item when an editor's cipher has no stored copy (row 3)", async () => {
      stateProvider.singleUser.getFake(userId, ENCRYPTED_CIPHERS).nextState({});
      const request = view({ favorite: true });

      await cipherService.updateWithServer(request, userId);

      expect(cipherSdkService.updateWithServer).toHaveBeenCalled();
      expect(cipherSdkService.updateUserFieldsWithServer).not.toHaveBeenCalled();
    });

    it("does not compare against a restricted stored copy for an editor (row 3)", async () => {
      store(restrictedData);
      const request = view({ favorite: true });

      await cipherService.updateWithServer(request, userId, view());

      expect(cipherService.decrypt).not.toHaveBeenCalled();
      expect(cipherSdkService.updateWithRevealedOriginal).toHaveBeenCalled();
      expect(cipherSdkService.updateUserFieldsWithServer).not.toHaveBeenCalled();
    });

    it("edits against the stored original when it is full (row 3)", async () => {
      store(cipherData);
      const request = view({ name: "changed" });
      const original = view();

      await cipherService.updateWithServer(request, userId, original);

      expect(cipherSdkService.updateWithServer).toHaveBeenCalledWith(
        request,
        userId,
        original,
        undefined,
      );
      expect(cipherSdkService.updateWithRevealedOriginal).not.toHaveBeenCalled();
    });

    it("edits a restricted stored cipher against the supplied full original (row 3)", async () => {
      store(restrictedData);
      const request = view({ name: "changed" });
      const original = view();
      const clearCacheSpy = jest.spyOn(cipherService, "clearCache");

      const result = await cipherService.updateWithServer(request, userId, original);

      expect(cipherSdkService.updateWithRevealedOriginal).toHaveBeenCalledWith(
        request,
        original,
        userId,
      );
      expect(clearCacheSpy).toHaveBeenCalledWith(userId);
      expect(cipherSdkService.updateWithServer).not.toHaveBeenCalled();
      expect(result).toBe(sdkResult);
    });

    it.each([
      ["no original", undefined],
      ["a restricted original", view({ partial: true })],
      ["an original of another cipher", view({ id: "6ff8c0b2-1d3e-4f8c-9b2d-1d3e4f8c0b29" })],
    ])("refuses a restricted stored cipher given %s (row 3)", async (_, original) => {
      store(restrictedData);

      await expect(
        cipherService.updateWithServer(view({ name: "changed" }), userId, original),
      ).rejects.toThrow(RestrictedCipherWriteError);

      expectNoSdkWrite();
    });

    it("sends deletes and restores of a restricted cipher to the server unchecked", async () => {
      store(restrictedData);

      await cipherService.deleteWithServer(cipherId, userId);
      await cipherService.softDeleteWithServer(cipherId, userId);
      await cipherService.restoreWithServer(cipherId, userId);

      expect(cipherSdkService.deleteWithServer).toHaveBeenCalledWith(cipherId, userId, false);
      expect(cipherSdkService.softDeleteWithServer).toHaveBeenCalledWith(cipherId, userId, false);
      expect(cipherSdkService.restoreWithServer).toHaveBeenCalledWith(cipherId, userId, false);
    });
  });

  describe("getDecryptedAttachmentBuffer", () => {
    const mockEncryptedContent = new Uint8Array([1, 2, 3]);
    const mockDecryptedContent = new Uint8Array([4, 5, 6]);

    it("should use SDK to decrypt", async () => {
      const cipher = new Cipher(cipherData);
      const attachment = new AttachmentView(cipher.attachments![0]);

      jest.spyOn(cipherService, "ciphers$").mockReturnValue(of({ [cipher.id]: cipherData }));
      cipherEncryptionService.decryptAttachmentContent.mockResolvedValue(mockDecryptedContent);
      const mockResponse = {
        arrayBuffer: jest.fn().mockResolvedValue(mockEncryptedContent.buffer),
      } as unknown as Response;

      const result = await cipherService.getDecryptedAttachmentBuffer(
        cipher.id as CipherId,
        attachment,
        mockResponse,
        userId,
      );

      expect(result).toEqual(mockDecryptedContent);
      expect(cipherEncryptionService.decryptAttachmentContent).toHaveBeenCalledWith(
        cipher,
        attachment,
        mockEncryptedContent,
        userId,
      );
    });
  });

  describe("shareWithServer()", () => {
    it("should delegate to cipherSdkService", async () => {
      const expectedCipher = new Cipher(cipherData);
      expectedCipher.organizationId = orgId;
      const cipherView = new CipherView(expectedCipher);
      cipherView.organizationId = null; // Ensure organizationId is null for this test
      const collectionIds = ["collection1", "collection2"] as CollectionId[];

      const sdkCipherView = new CipherView(expectedCipher);
      const sdkServiceSpy = jest
        .spyOn(cipherSdkService, "shareWithServer")
        .mockResolvedValue(sdkCipherView);
      cipherEncryptionService.encrypt.mockResolvedValue({
        cipher: expectedCipher,
        encryptedFor: userId,
      });
      const clearCacheSpy = jest.spyOn(cipherService as any, "clearCache");

      const result = await cipherService.shareWithServer(cipherView, orgId, collectionIds, userId);

      expect(sdkServiceSpy).toHaveBeenCalledWith(
        cipherView,
        orgId,
        collectionIds,
        userId,
        undefined,
      );
      expect(clearCacheSpy).toHaveBeenCalledWith(userId);
      expect(result).toEqual(expectedCipher);
    });

    it("should pass originalCipherView to cipherSdkService", async () => {
      const expectedCipher = new Cipher(cipherData);
      const cipherView = new CipherView(expectedCipher);
      cipherView.organizationId = null;
      const originalCipherView = new CipherView(expectedCipher);
      originalCipherView.name = "Original Cipher";
      const collectionIds = ["collection1"] as CollectionId[];

      const sdkCipherView = new CipherView(expectedCipher);
      const sdkServiceSpy = jest
        .spyOn(cipherSdkService, "shareWithServer")
        .mockResolvedValue(sdkCipherView);
      cipherEncryptionService.encrypt.mockResolvedValue({
        cipher: expectedCipher,
        encryptedFor: userId,
      });

      await cipherService.shareWithServer(
        cipherView,
        orgId,
        collectionIds,
        userId,
        originalCipherView,
      );

      expect(sdkServiceSpy).toHaveBeenCalledWith(
        cipherView,
        orgId,
        collectionIds,
        userId,
        originalCipherView,
      );
    });

    it("should throw when cipher already has organization", async () => {
      const expectedCipher = new Cipher(cipherData);
      expectedCipher.organizationId = orgId;
      const cipherView = new CipherView(expectedCipher);
      cipherView.organizationId = orgId; // Cipher already has organization
      const collectionIds = ["collection1"] as CollectionId[];

      await expect(
        cipherService.shareWithServer(cipherView, orgId, collectionIds, userId),
      ).rejects.toThrow("Cipher is already associated with an organization.");
    });

    it("returns the stored cipher without encrypting when the result is restricted", async () => {
      const cipherView = new CipherView(new Cipher(cipherData));
      cipherView.organizationId = null;
      const restrictedView = new CipherView(new Cipher(cipherData));
      restrictedView.partial = true;
      const storedCipher = new Cipher(cipherData);

      jest.spyOn(cipherSdkService, "shareWithServer").mockResolvedValue(restrictedView);
      const getSpy = jest.spyOn(cipherService, "get").mockResolvedValue(storedCipher);

      const result = await cipherService.shareWithServer(
        cipherView,
        orgId,
        ["collection1"] as CollectionId[],
        userId,
      );

      expect(getSpy).toHaveBeenCalledWith(cipherView.id, userId);
      expect(cipherEncryptionService.encrypt).not.toHaveBeenCalled();
      expect(result).toBe(storedCipher);
    });
  });

  describe("shareManyWithServer()", () => {
    it("should delegate to cipherSdkService", async () => {
      const cipherView1 = new CipherView(new Cipher(cipherData));
      cipherView1.organizationId = null;
      const cipherView2 = new CipherView(new Cipher(cipherData));
      cipherView2.organizationId = null;
      const collectionIds = ["collection1"] as CollectionId[];

      const sdkServiceSpy = jest
        .spyOn(cipherSdkService, "shareManyWithServer")
        .mockResolvedValue([]);
      const clearCacheSpy = jest.spyOn(cipherService as any, "clearCache");

      await cipherService.shareManyWithServer(
        [cipherView1, cipherView2],
        orgId,
        collectionIds,
        userId,
      );

      expect(sdkServiceSpy).toHaveBeenCalledWith(
        [cipherView1, cipherView2],
        orgId,
        collectionIds,
        userId,
      );
      expect(clearCacheSpy).toHaveBeenCalledWith(userId);
    });

    it("should throw when any cipher already has organization", async () => {
      const cipherView1 = new CipherView(new Cipher(cipherData));
      cipherView1.organizationId = null;
      const cipherView2 = new CipherView(new Cipher(cipherData));
      cipherView2.organizationId = orgId; // Second cipher already has organization
      const collectionIds = ["collection1"] as CollectionId[];

      await expect(
        cipherService.shareManyWithServer([cipherView1, cipherView2], orgId, collectionIds, userId),
      ).rejects.toThrow("Cipher is already associated with an organization.");
    });
  });

  describe("decryptCiphersWithSdk", () => {
    let mockCiphers: Cipher[];
    const cipher1_id = "11111111-1111-1111-1111-111111111111";
    const cipher2_id = "22222222-2222-2222-2222-222222222222";

    beforeEach(() => {
      const originalUserKey = new SymmetricCryptoKey(new Uint8Array(32)) as UserKey;
      const orgKey = new SymmetricCryptoKey(new Uint8Array(32)) as OrgKey;
      const keys = {
        userKey: originalUserKey,
        orgKeys: { [orgId]: orgKey },
      } as CipherDecryptionKeys;
      keyService.cipherDecryptionKeys$.mockReturnValue(of(keys));

      mockCiphers = [
        new Cipher({ ...cipherData, id: cipher1_id }),
        new Cipher({ ...cipherData, id: cipher2_id }),
      ];
    });

    it("should use the SDK for decryption and mark failures", async () => {
      const successListView = { id: cipher1_id, name: "Success 1" } as unknown as CipherListView;
      cipherEncryptionService.decryptManyWithFailures.mockResolvedValue([
        [successListView],
        [mockCiphers[1]],
      ]);

      const [successes, failures] = await (cipherService as any).decryptCiphersWithSdk(
        mockCiphers,
        userId,
      );

      expect(cipherEncryptionService.decryptManyWithFailures).toHaveBeenCalledWith(
        mockCiphers,
        userId,
      );
      expect(successes).toEqual([successListView]);
      expect(failures).toHaveLength(1);
      expect(failures[0].id).toBe(cipher2_id);
      expect(failures[0].decryptionFailure).toBe(true);
    });

    it("excludes ciphers with no key for their org before calling into the SDK", async () => {
      const missingOrgId = "5ff8c0b2-1d3e-4f8c-9b2d-1d3e4f8c0b22" as OrganizationId;
      const orphanedCipher = new Cipher({
        ...cipherData,
        id: "33333333-3333-3333-3333-333333333333",
        organizationId: missingOrgId,
      });
      cipherEncryptionService.decryptManyWithFailures.mockResolvedValue([[], []]);

      await (cipherService as any).decryptCiphersWithSdk([...mockCiphers, orphanedCipher], userId);

      // The orphaned cipher is dropped before the SDK is ever asked to decrypt it.
      expect(cipherEncryptionService.decryptManyWithFailures).toHaveBeenCalledWith(
        mockCiphers,
        userId,
      );
    });

    it("passes PAM-gated ciphers through the SDK like any other cipher", async () => {
      const gatedCipher = new Cipher({ ...cipherData, id: cipher1_id, organizationId: orgId });
      gatedCipher.partialData = '{"Name":"enc-name"}';
      const normalCipher = new Cipher({ ...cipherData, id: cipher2_id, organizationId: orgId });
      cipherEncryptionService.decryptManyWithFailures.mockResolvedValue([
        [
          { id: cipher1_id, name: "Gated item", partial: true } as unknown as CipherListView,
          { id: cipher2_id, name: "Normal item" } as unknown as CipherListView,
        ],
        [],
      ]);

      const [successes] = await (cipherService as any).decryptCiphersWithSdk(
        [gatedCipher, normalCipher],
        userId,
      );

      expect(cipherEncryptionService.decryptManyWithFailures).toHaveBeenCalledWith(
        [gatedCipher, normalCipher],
        userId,
      );
      expect(successes.map((c: CipherListView) => c.name)).toEqual(["Gated item", "Normal item"]);
    });
  });

  describe("softDelete", () => {
    it("clears archivedDate when soft deleting", async () => {
      const cipherId = "cipher-id-1" as CipherId;
      const archivedCipher = {
        ...cipherData,
        id: cipherId,
        archivedDate: "2024-01-01T12:00:00.000Z",
      } as CipherData;

      const ciphers = { [cipherId]: archivedCipher } as Record<CipherId, CipherData>;
      stateProvider.singleUser.getFake(mockUserId, ENCRYPTED_CIPHERS).nextState(ciphers);

      await cipherService.softDelete(cipherId, mockUserId);

      const result = await firstValueFrom(
        stateProvider.singleUser.getFake(mockUserId, ENCRYPTED_CIPHERS).state$,
      );
      expect(result[cipherId].archivedDate).toEqual("2024-01-01T12:00:00.000Z");
      expect(result[cipherId].deletedDate).toBeDefined();
    });
  });

  describe("deleteWithServer()", () => {
    const testCipherId = "5ff8c0b2-1d3e-4f8c-9b2d-1d3e4f8c0b22" as CipherId;

    it("should use SDK to delete cipher", async () => {
      const sdkServiceSpy = jest
        .spyOn(cipherSdkService, "deleteWithServer")
        .mockResolvedValue(undefined);
      const clearCacheSpy = jest.spyOn(cipherService as any, "clearCache");

      await cipherService.deleteWithServer(testCipherId, userId, false);

      expect(sdkServiceSpy).toHaveBeenCalledWith(testCipherId, userId, false);
      expect(clearCacheSpy).toHaveBeenCalledWith(userId);
    });

    it("should use SDK admin delete when asAdmin is true", async () => {
      const sdkServiceSpy = jest
        .spyOn(cipherSdkService, "deleteWithServer")
        .mockResolvedValue(undefined);
      const clearCacheSpy = jest.spyOn(cipherService as any, "clearCache");

      await cipherService.deleteWithServer(testCipherId, userId, true);

      expect(sdkServiceSpy).toHaveBeenCalledWith(testCipherId, userId, true);
      expect(clearCacheSpy).toHaveBeenCalledWith(userId);
    });
  });

  describe("deleteManyWithServer()", () => {
    const testCipherIds = [
      "5ff8c0b2-1d3e-4f8c-9b2d-1d3e4f8c0b22" as CipherId,
      "6ff8c0b2-1d3e-4f8c-9b2d-1d3e4f8c0b23" as CipherId,
    ];

    it("should use SDK to delete multiple ciphers", async () => {
      const sdkServiceSpy = jest
        .spyOn(cipherSdkService, "deleteManyWithServer")
        .mockResolvedValue(undefined);
      const clearCacheSpy = jest.spyOn(cipherService as any, "clearCache");

      await cipherService.deleteManyWithServer(testCipherIds, userId, false);

      expect(sdkServiceSpy).toHaveBeenCalledWith(testCipherIds, userId, false, undefined);
      expect(clearCacheSpy).toHaveBeenCalledWith(userId);
    });

    it("should use SDK admin delete many when asAdmin is true", async () => {
      const sdkServiceSpy = jest
        .spyOn(cipherSdkService, "deleteManyWithServer")
        .mockResolvedValue(undefined);
      const clearCacheSpy = jest.spyOn(cipherService as any, "clearCache");

      await cipherService.deleteManyWithServer(testCipherIds, userId, true, orgId);

      expect(sdkServiceSpy).toHaveBeenCalledWith(testCipherIds, userId, true, orgId);
      expect(clearCacheSpy).toHaveBeenCalledWith(userId);
    });
  });

  describe("deleteAttachmentWithServer()", () => {
    const testCipherId = "5ff8c0b2-1d3e-4f8c-9b2d-1d3e4f8c0b22" as CipherId;
    const testAttachmentId = "a1";

    it("should clearCache and use SDK", async () => {
      const updatedCipher = new Cipher(cipherData);
      updatedCipher.revisionDate = new Date("2026-04-23T12:00:00.000Z");

      const sdkServiceSpy = jest
        .spyOn(cipherSdkService, "deleteAttachmentWithServer")
        .mockResolvedValue(updatedCipher);
      const clearCacheSpy = jest.spyOn(cipherService as any, "clearCache");

      const result = await cipherService.deleteAttachmentWithServer(
        testCipherId,
        testAttachmentId,
        userId,
      );

      expect(clearCacheSpy).toHaveBeenCalledWith(userId);
      expect(sdkServiceSpy).toHaveBeenCalledWith(testCipherId, testAttachmentId, userId, false);
      expect(result).toEqual(updatedCipher.toCipherData());
    });

    it("should clearCache and use SDK admin path when admin is true", async () => {
      const updatedCipher = new Cipher(cipherData);
      updatedCipher.revisionDate = new Date("2026-04-23T12:00:00.000Z");

      const sdkServiceSpy = jest
        .spyOn(cipherSdkService, "deleteAttachmentWithServer")
        .mockResolvedValue(updatedCipher);
      const clearCacheSpy = jest.spyOn(cipherService as any, "clearCache");

      const result = await cipherService.deleteAttachmentWithServer(
        testCipherId,
        testAttachmentId,
        userId,
        true,
      );

      expect(clearCacheSpy).toHaveBeenCalledWith(userId);
      expect(sdkServiceSpy).toHaveBeenCalledWith(testCipherId, testAttachmentId, userId, true);
      expect(result).toEqual(updatedCipher.toCipherData());
    });
  });

  describe("upgradeOldCipherAttachments()", () => {
    it("should return cipher unchanged when there are no old attachments", async () => {
      const view = new CipherView(new Cipher(cipherData));
      view.attachments = [];

      const apiSpy = jest.spyOn(apiService, "getAttachmentData");

      const result = await cipherService.upgradeOldCipherAttachments(view, userId);

      expect(result).toBe(view);
      expect(apiSpy).not.toHaveBeenCalled();
    });

    it("routes each legacy attachment through upgradeAttachment", async () => {
      const view = new CipherView(new Cipher(cipherData));
      const legacyAttachment = new AttachmentView();
      legacyAttachment.id = "legacy-attachment-id";
      legacyAttachment.fileName = "legacy.txt";
      legacyAttachment.key = null;
      view.attachments = [legacyAttachment];

      // The SDK returns the decrypted, post-upgrade view.
      const upgradedView = new CipherView(new Cipher(cipherData));
      cipherSdkService.upgradeAttachment.mockResolvedValue(upgradedView);

      jest.spyOn(cipherService, "get").mockResolvedValue(new Cipher(cipherData));
      const decryptSpy = jest.spyOn(cipherService, "decrypt");

      const apiSpy = jest.spyOn(apiService, "getAttachmentData");

      const result = await cipherService.upgradeOldCipherAttachments(view, userId);

      expect(cipherSdkService.upgradeAttachment).toHaveBeenCalledWith(
        view.id,
        "legacy-attachment-id",
        userId,
      );
      // Returns the SDK's view directly — no re-fetch/re-decrypt round-trip.
      expect(result).toBe(upgradedView);
      expect(decryptSpy).not.toHaveBeenCalled();
      // The SDK owns the re-upload and the legacy delete; the client does not upload.
      expect(cipherFileUploadService.uploadPrepared).not.toHaveBeenCalled();
      expect(apiSpy).not.toHaveBeenCalled();
    });
  });

  describe("softDeleteWithServer()", () => {
    const testCipherId = "5ff8c0b2-1d3e-4f8c-9b2d-1d3e4f8c0b22" as CipherId;

    it("should use SDK to soft delete cipher", async () => {
      const sdkServiceSpy = jest
        .spyOn(cipherSdkService, "softDeleteWithServer")
        .mockResolvedValue(undefined);
      const clearCacheSpy = jest.spyOn(cipherService as any, "clearCache");

      await cipherService.softDeleteWithServer(testCipherId, userId, false);

      expect(sdkServiceSpy).toHaveBeenCalledWith(testCipherId, userId, false);
      expect(clearCacheSpy).toHaveBeenCalledWith(userId);
    });

    it("should use SDK admin soft delete when asAdmin is true", async () => {
      const sdkServiceSpy = jest
        .spyOn(cipherSdkService, "softDeleteWithServer")
        .mockResolvedValue(undefined);
      const clearCacheSpy = jest.spyOn(cipherService as any, "clearCache");

      await cipherService.softDeleteWithServer(testCipherId, userId, true);

      expect(sdkServiceSpy).toHaveBeenCalledWith(testCipherId, userId, true);
      expect(clearCacheSpy).toHaveBeenCalledWith(userId);
    });
  });

  describe("softDeleteManyWithServer()", () => {
    const testCipherIds = [
      "5ff8c0b2-1d3e-4f8c-9b2d-1d3e4f8c0b22" as CipherId,
      "6ff8c0b2-1d3e-4f8c-9b2d-1d3e4f8c0b23" as CipherId,
    ];

    it("should use SDK to soft delete multiple ciphers", async () => {
      const sdkServiceSpy = jest
        .spyOn(cipherSdkService, "softDeleteManyWithServer")
        .mockResolvedValue(undefined);
      const clearCacheSpy = jest.spyOn(cipherService as any, "clearCache");

      await cipherService.softDeleteManyWithServer(testCipherIds, userId, false);

      expect(sdkServiceSpy).toHaveBeenCalledWith(testCipherIds, userId, false, undefined);
      expect(clearCacheSpy).toHaveBeenCalledWith(userId);
    });

    it("should use SDK admin soft delete many when asAdmin is true", async () => {
      const sdkServiceSpy = jest
        .spyOn(cipherSdkService, "softDeleteManyWithServer")
        .mockResolvedValue(undefined);
      const clearCacheSpy = jest.spyOn(cipherService as any, "clearCache");

      await cipherService.softDeleteManyWithServer(testCipherIds, userId, true, orgId);

      expect(sdkServiceSpy).toHaveBeenCalledWith(testCipherIds, userId, true, orgId);
      expect(clearCacheSpy).toHaveBeenCalledWith(userId);
    });
  });

  describe("getAllFromApiForOrganization()", () => {
    const testOrgId = "4ff8c0b2-1d3e-4f8c-9b2d-1d3e4f8c0b21" as OrganizationId;

    it("should use SDK to list organization ciphers", async () => {
      const mockCipher1 = new Cipher(cipherData);
      const mockCipher2 = new Cipher(cipherData);

      const mockCipherView1 = new CipherView();
      mockCipherView1.name = "Test Cipher 1";
      const mockCipherView2 = new CipherView();
      mockCipherView2.name = "Test Cipher 2";

      const sdkServiceSpy = jest
        .spyOn(cipherSdkService, "getAllFromApiForOrganization")
        .mockResolvedValue([[mockCipher1, mockCipher2], []]);

      cipherEncryptionService.decryptManyLegacy.mockResolvedValue([
        [mockCipherView1, mockCipherView2],
        [],
      ]);

      const result = await cipherService.getAllFromApiForOrganization(testOrgId, true);

      expect(sdkServiceSpy).toHaveBeenCalledWith(testOrgId, mockUserId, true);
      expect(cipherEncryptionService.decryptManyLegacy).toHaveBeenCalledWith(
        [mockCipher1, mockCipher2],
        mockUserId,
      );
      expect(result).toHaveLength(2);
      expect(result[0]).toBeInstanceOf(CipherView);
      expect(result[1]).toBeInstanceOf(CipherView);
    });

    it("should use SDK with includeMemberItems=false when not provided", async () => {
      const sdkServiceSpy = jest
        .spyOn(cipherSdkService, "getAllFromApiForOrganization")
        .mockResolvedValue([[], []]);

      cipherEncryptionService.decryptManyLegacy.mockResolvedValue([[], []]);

      await cipherService.getAllFromApiForOrganization(testOrgId);

      expect(sdkServiceSpy).toHaveBeenCalledWith(testOrgId, mockUserId, false);
    });

    it("should return only the successes when some ciphers fail to decrypt", async () => {
      const success = new CipherView();
      const failure = new CipherView();
      failure.decryptionFailure = true;

      jest.spyOn(cipherSdkService, "getAllFromApiForOrganization").mockResolvedValue([[], []]);
      cipherEncryptionService.decryptManyLegacy.mockResolvedValue([[success], [failure]]);

      const result = await cipherService.getAllFromApiForOrganization(testOrgId);

      expect(result).toEqual([success]);
    });
  });

  describe("getAllFromApiForOrganizationWithFailures()", () => {
    const testOrgId = "4ff8c0b2-1d3e-4f8c-9b2d-1d3e4f8c0b21" as OrganizationId;

    it("should return sorted successes and the failures", async () => {
      const mockCipher = new Cipher(cipherData);

      const successB = new CipherView();
      successB.name = "B";
      const successA = new CipherView();
      successA.name = "A";
      const failure1 = new CipherView();
      failure1.decryptionFailure = true;
      const failure2 = new CipherView();
      failure2.decryptionFailure = true;

      const sdkServiceSpy = jest
        .spyOn(cipherSdkService, "getAllFromApiForOrganization")
        .mockResolvedValue([[mockCipher], []]);
      cipherEncryptionService.decryptManyLegacy.mockResolvedValue([
        [successB, successA],
        [failure1, failure2],
      ]);

      const result = await cipherService.getAllFromApiForOrganizationWithFailures(testOrgId, true);

      expect(sdkServiceSpy).toHaveBeenCalledWith(testOrgId, mockUserId, true);
      expect(cipherEncryptionService.decryptManyLegacy).toHaveBeenCalledWith(
        [mockCipher],
        mockUserId,
      );
      expect(result).toEqual({
        successes: [successA, successB],
        failures: [failure1, failure2],
      });
    });

    it("should return empty results when SDK throws", async () => {
      jest
        .spyOn(cipherSdkService, "getAllFromApiForOrganization")
        .mockRejectedValue(new Error("SDK error"));

      const result = await cipherService.getAllFromApiForOrganizationWithFailures(testOrgId);

      expect(result).toEqual({ successes: [], failures: [] });
    });
  });

  describe("getManyFromApiForOrganization()", () => {
    const testOrgId = "4ff8c0b2-1d3e-4f8c-9b2d-1d3e4f8c0b21" as OrganizationId;

    it("should use SDK to list assigned organization ciphers", async () => {
      const mockCipher1 = new Cipher(cipherData);
      const mockCipher2 = new Cipher(cipherData);

      const mockCipherView1 = new CipherView();
      mockCipherView1.name = "Test Cipher 1";
      const mockCipherView2 = new CipherView();
      mockCipherView2.name = "Test Cipher 2";

      const sdkServiceSpy = jest
        .spyOn(cipherSdkService, "getManyFromApiForOrganization")
        .mockResolvedValue([[mockCipher1, mockCipher2], []]);

      cipherEncryptionService.decryptManyLegacy.mockResolvedValue([
        [mockCipherView1, mockCipherView2],
        [],
      ]);

      const apiSpy = jest.spyOn(apiService, "send");

      const result = await cipherService.getManyFromApiForOrganization(testOrgId);

      expect(sdkServiceSpy).toHaveBeenCalledWith(testOrgId, mockUserId);
      expect(apiSpy).not.toHaveBeenCalled();
      expect(cipherEncryptionService.decryptManyLegacy).toHaveBeenCalledWith(
        [mockCipher1, mockCipher2],
        mockUserId,
      );
      expect(result).toHaveLength(2);
      expect(result[0]).toBeInstanceOf(CipherView);
      expect(result[1]).toBeInstanceOf(CipherView);
    });

    it("should return empty array when SDK throws", async () => {
      jest
        .spyOn(cipherSdkService, "getManyFromApiForOrganization")
        .mockRejectedValue(new Error("SDK error"));

      const result = await cipherService.getManyFromApiForOrganization(testOrgId);

      expect(result).toEqual([]);
    });

    it("should return only the successes when some ciphers fail to decrypt", async () => {
      const success = new CipherView();
      const failure = new CipherView();
      failure.decryptionFailure = true;

      jest.spyOn(cipherSdkService, "getManyFromApiForOrganization").mockResolvedValue([[], []]);
      cipherEncryptionService.decryptManyLegacy.mockResolvedValue([[success], [failure]]);

      const result = await cipherService.getManyFromApiForOrganization(testOrgId);

      expect(result).toEqual([success]);
    });
  });

  describe("getManyFromApiForOrganizationWithFailures()", () => {
    const testOrgId = "4ff8c0b2-1d3e-4f8c-9b2d-1d3e4f8c0b21" as OrganizationId;

    it("should return sorted successes and the failures", async () => {
      const mockCipher = new Cipher(cipherData);

      const successB = new CipherView();
      successB.name = "B";
      const successA = new CipherView();
      successA.name = "A";
      const failure1 = new CipherView();
      failure1.decryptionFailure = true;
      const failure2 = new CipherView();
      failure2.decryptionFailure = true;

      const sdkServiceSpy = jest
        .spyOn(cipherSdkService, "getManyFromApiForOrganization")
        .mockResolvedValue([[mockCipher], []]);
      cipherEncryptionService.decryptManyLegacy.mockResolvedValue([
        [successB, successA],
        [failure1, failure2],
      ]);

      const result = await cipherService.getManyFromApiForOrganizationWithFailures(testOrgId);

      expect(sdkServiceSpy).toHaveBeenCalledWith(testOrgId, mockUserId);
      expect(cipherEncryptionService.decryptManyLegacy).toHaveBeenCalledWith(
        [mockCipher],
        mockUserId,
      );
      expect(result).toEqual({
        successes: [successA, successB],
        failures: [failure1, failure2],
      });
    });

    it("should return empty results when SDK throws", async () => {
      jest
        .spyOn(cipherSdkService, "getManyFromApiForOrganization")
        .mockRejectedValue(new Error("SDK error"));

      const result = await cipherService.getManyFromApiForOrganizationWithFailures(testOrgId);

      expect(result).toEqual({ successes: [], failures: [] });
    });
  });

  describe("getCiphersOrganizationLogins()", () => {
    const testOrgId = "4ff8c0b2-1d3e-4f8c-9b2d-1d3e4f8c0b21" as OrganizationId;

    it("should return sorted successes and failures from the SDK", async () => {
      const cipherViewB = new CipherView();
      cipherViewB.name = "B Login";
      const cipherViewA = new CipherView();
      cipherViewA.name = "A Login";
      const failedCipherView = new CipherView();
      failedCipherView.decryptionFailure = true;

      const sdkServiceSpy = jest
        .spyOn(cipherSdkService, "getOrganizationLoginCiphers")
        .mockResolvedValue({ successes: [cipherViewB, cipherViewA], failures: [failedCipherView] });
      const apiSpy = jest.spyOn(apiService, "send");

      const result = await cipherService.getCiphersOrganizationLogins(testOrgId);

      expect(sdkServiceSpy).toHaveBeenCalledWith(testOrgId, mockUserId);
      expect(apiSpy).not.toHaveBeenCalled();
      expect(result.successes.map((c) => c.name)).toEqual(["A Login", "B Login"]);
      expect(result.failures).toEqual([failedCipherView]);
    });

    it("should propagate SDK errors", async () => {
      jest
        .spyOn(cipherSdkService, "getOrganizationLoginCiphers")
        .mockRejectedValue(new Error("SDK error"));

      await expect(cipherService.getCiphersOrganizationLogins(testOrgId)).rejects.toThrow(
        "SDK error",
      );
    });
  });

  describe("bulkUpdateCollectionsWithServer()", () => {
    const testOrgId = "4ff8c0b2-1d3e-4f8c-9b2d-1d3e4f8c0b21" as OrganizationId;
    const testCipherIds = [
      "5ff8c0b2-1d3e-4f8c-9b2d-1d3e4f8c0b22" as CipherId,
      "6ff8c0b2-1d3e-4f8c-9b2d-1d3e4f8c0b23" as CipherId,
    ];
    const testCollectionIds = ["7ff8c0b2-1d3e-4f8c-9b2d-1d3e4f8c0b24" as CollectionId];

    it("should use SDK to bulk update collections", async () => {
      const sdkServiceSpy = jest
        .spyOn(cipherSdkService, "bulkUpdateCollectionsWithServer")
        .mockResolvedValue(undefined);
      const clearCacheSpy = jest.spyOn(cipherService as any, "clearCache");
      const apiSpy = jest.spyOn(apiService, "send");

      await cipherService.bulkUpdateCollectionsWithServer(
        testOrgId,
        mockUserId,
        testCipherIds,
        testCollectionIds,
        true,
      );

      expect(sdkServiceSpy).toHaveBeenCalledWith(
        testOrgId,
        mockUserId,
        testCipherIds,
        testCollectionIds,
        true,
      );
      expect(clearCacheSpy).toHaveBeenCalledWith(mockUserId);
      expect(apiSpy).not.toHaveBeenCalled();
    });
  });

  describe("moveManyWithServer()", () => {
    const testCipherIds = [
      "5ff8c0b2-1d3e-4f8c-9b2d-1d3e4f8c0b22",
      "6ff8c0b2-1d3e-4f8c-9b2d-1d3e4f8c0b23",
    ];
    const testFolderId = "7ff8c0b2-1d3e-4f8c-9b2d-1d3e4f8c0b24";

    it("should use SDK to move ciphers", async () => {
      const sdkServiceSpy = jest
        .spyOn(cipherSdkService, "moveManyWithServer")
        .mockResolvedValue(undefined);
      const clearCacheSpy = jest.spyOn(cipherService as any, "clearCache");

      await cipherService.moveManyWithServer(testCipherIds, testFolderId, mockUserId);

      expect(sdkServiceSpy).toHaveBeenCalledWith(testCipherIds, testFolderId, mockUserId);
      expect(clearCacheSpy).toHaveBeenCalledWith(mockUserId);
    });
  });

  describe("getAllDecrypted()", () => {
    it("should use SDK to list and decrypt ciphers", async () => {
      const mockCipherView1 = new CipherView();
      mockCipherView1.name = "Test Cipher 1";
      const mockCipherView2 = new CipherView();
      mockCipherView2.name = "Test Cipher 2";

      jest
        .spyOn(cipherService, "ciphers$")
        .mockReturnValue(
          of({ a: { ...cipherData, id: "a" }, b: { ...cipherData, id: "b" } } as Record<
            CipherId,
            CipherData
          >),
        );
      cipherEncryptionService.decrypt
        .mockResolvedValueOnce(mockCipherView1)
        .mockResolvedValueOnce(mockCipherView2);

      const result = await cipherService.getAllDecrypted(mockUserId);

      expect(cipherEncryptionService.decrypt).toHaveBeenCalledTimes(2);
      expect(result).toHaveLength(2);
      expect(result[0]).toBeInstanceOf(CipherView);
      expect(result[1]).toBeInstanceOf(CipherView);
    });

    it("decrypts on every call", async () => {
      jest
        .spyOn(cipherService, "ciphers$")
        .mockReturnValue(of({ a: { ...cipherData, id: "a" } } as Record<CipherId, CipherData>));
      cipherEncryptionService.decrypt.mockResolvedValue(new CipherView());

      await cipherService.getAllDecrypted(mockUserId);
      await cipherService.getAllDecrypted(mockUserId);

      expect(cipherEncryptionService.decrypt).toHaveBeenCalledTimes(2);
    });
  });

  describe("upsert", () => {
    const restrictedId = "restricted" as CipherId;
    const otherId = "other" as CipherId;
    const stored = (id: CipherId, restricted: boolean, name = "stored") =>
      Object.assign(new CipherData(), {
        ...cipherData,
        id,
        name,
        partialData: restricted ? "{}" : undefined,
      });
    const state = () =>
      firstValueFrom(stateProvider.singleUser.getFake(userId, ENCRYPTED_CIPHERS).state$);

    beforeEach(() => {
      stateProvider.singleUser.getFake(userId, ENCRYPTED_CIPHERS).nextState({});
    });

    it("keeps a stored restricted copy when the incoming copy is full", async () => {
      const kept = stored(restrictedId, true);
      stateProvider.singleUser
        .getFake(userId, ENCRYPTED_CIPHERS)
        .nextState({ [restrictedId]: kept });

      await cipherService.upsert(stored(restrictedId, false, "incoming"), userId);

      expect((await state())[restrictedId]).toEqual(kept);
      expect(logService.debug).toHaveBeenCalledWith(
        "Kept 1 stored restricted cipher(s); did not save a full copy.",
      );
    });

    it("skips the write and keeps the cache when every item is kept", async () => {
      stateProvider.singleUser
        .getFake(userId, ENCRYPTED_CIPHERS)
        .nextState({ [restrictedId]: stored(restrictedId, true) });
      const clearCache = jest.spyOn(cipherService, "clearCache");

      await cipherService.upsert(stored(restrictedId, false, "incoming"), userId);

      expect(clearCache).not.toHaveBeenCalled();
      expect(
        stateProvider.singleUser.getFake(userId, ENCRYPTED_CIPHERS).nextMock,
      ).not.toHaveBeenCalled();
    });

    it("skips the write and keeps the cache when the data is already stored", async () => {
      const incoming = stored(otherId, false);
      // Storage returns a parsed copy, whose keys are in a different order.
      const parsed = CipherData.fromJSON(JSON.parse(JSON.stringify(incoming)));
      const state = stateProvider.singleUser.getFake(userId, ENCRYPTED_CIPHERS);
      state.nextState({ [otherId]: parsed });
      const clearCache = jest.spyOn(cipherService, "clearCache");

      await cipherService.upsert(incoming, userId);

      expect(clearCache).not.toHaveBeenCalled();
      expect(state.nextMock).not.toHaveBeenCalled();
    });

    // Two notifications for one cipher both pass the revision check, then save the same version:
    //   save 1: clear views -> write -> storage event -> decrypt views
    //   save 2: clear views -> identical write -> no storage event
    it("keeps the list views when a second notification saves the same cipher", async () => {
      const raceUserId = Utils.newGuid() as UserId;
      const view = { id: otherId, name: "decrypted" } as unknown as CipherListView;
      keyService.cipherDecryptionKeys$.mockReturnValue(of({} as CipherDecryptionKeys));
      cipherEncryptionService.decryptManyWithFailures.mockResolvedValue([[view], []]);

      // Like chrome.storage.onChanged, emit only when the serialized data differs.
      // https://developer.chrome.com/docs/extensions/reference/api/storage#event-onChanged
      const fake = stateProvider.singleUser.getFake(raceUserId, ENCRYPTED_CIPHERS);
      const emit = fake.nextState.bind(fake);
      let saved: string | undefined;
      jest.spyOn(fake, "nextState").mockImplementation((next) => {
        const serialized = JSON.stringify(next);
        if (serialized === saved) {
          return;
        }
        saved = serialized;
        emit(JSON.parse(serialized));
      });
      fake.nextState({ [otherId]: stored(otherId, false, "old") });

      let latest: unknown;
      const sub = cipherService.cipherListViews$(raceUserId).subscribe((views) => {
        latest = views;
      });
      const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

      await cipherService.upsert(stored(otherId, false, "new"), raceUserId);
      await settle();
      expect(latest).toEqual([view]);

      await cipherService.upsert(stored(otherId, false, "new"), raceUserId);
      await settle();
      expect(latest).toEqual([view]);

      sub.unsubscribe();
    });

    it("writes a changed cipher when another in the call is already stored", async () => {
      stateProvider.singleUser.getFake(userId, ENCRYPTED_CIPHERS).nextState({
        [restrictedId]: stored(restrictedId, true),
        [otherId]: stored(otherId, false),
      });
      const changed = stored(otherId, false, "incoming");

      await cipherService.upsert([stored(restrictedId, true), changed], userId);

      expect((await state())[otherId]).toEqual(changed);
    });

    it("writes changed collections when the revision date is unchanged", async () => {
      stateProvider.singleUser
        .getFake(userId, ENCRYPTED_CIPHERS)
        .nextState({ [otherId]: stored(otherId, false) });
      const incoming = Object.assign(stored(otherId, false), { collectionIds: ["new"] });

      await cipherService.upsert(incoming, userId);

      expect((await state())[otherId].collectionIds).toEqual(["new"]);
    });

    it("replaces a stored restricted copy with an incoming restricted copy", async () => {
      stateProvider.singleUser
        .getFake(userId, ENCRYPTED_CIPHERS)
        .nextState({ [restrictedId]: stored(restrictedId, true) });
      const incoming = stored(restrictedId, true, "incoming");

      await cipherService.upsert(incoming, userId);

      expect((await state())[restrictedId]).toEqual(incoming);
    });

    it("replaces a stored full copy with an incoming restricted copy", async () => {
      stateProvider.singleUser
        .getFake(userId, ENCRYPTED_CIPHERS)
        .nextState({ [restrictedId]: stored(restrictedId, false) });
      const incoming = stored(restrictedId, true, "incoming");

      await cipherService.upsert(incoming, userId);

      expect((await state())[restrictedId]).toEqual(incoming);
    });

    it("adds a cipher with no stored copy", async () => {
      const incoming = stored(otherId, false, "incoming");

      await cipherService.upsert(incoming, userId);

      expect((await state())[otherId]).toEqual(incoming);
    });

    it("keeps one item and writes another in the same call", async () => {
      const kept = stored(restrictedId, true);
      stateProvider.singleUser
        .getFake(userId, ENCRYPTED_CIPHERS)
        .nextState({ [restrictedId]: kept });
      const written = stored(otherId, false, "incoming");

      await cipherService.upsert([stored(restrictedId, false, "incoming"), written], userId);

      const result = await state();
      expect(result[restrictedId]).toEqual(kept);
      expect(result[otherId]).toEqual(written);
    });
  });

  describe("updateUserFields", () => {
    const id = cipherData.id as CipherId;
    // Clears the folder, to show a cleared field overwrites the stored one.
    const fields: Pick<CipherData, "folderId" | "favorite" | "archivedDate"> = {
      folderId: undefined,
      favorite: true,
      archivedDate: "2025-01-02T00:00:00.000Z",
    };
    const state = () =>
      firstValueFrom(stateProvider.singleUser.getFake(userId, ENCRYPTED_CIPHERS).state$);

    it.each([
      ["full", undefined],
      ["restricted", "{}"],
    ])("sets only the user fields on a stored %s copy", async (_, partialData) => {
      const stored = { ...cipherData, partialData } as CipherData;
      stateProvider.singleUser.getFake(userId, ENCRYPTED_CIPHERS).nextState({ [id]: stored });

      const result = await cipherService.updateUserFields(id, fields, userId);

      expect(result).toBe(true);
      expect((await state())[id]).toEqual({ ...stored, ...fields });
    });

    it("does not write or clear the cache when the cipher is not stored", async () => {
      stateProvider.singleUser.getFake(userId, ENCRYPTED_CIPHERS).nextState({});
      const clearCache = jest.spyOn(cipherService, "clearCache");

      const result = await cipherService.updateUserFields(id, fields, userId);

      expect(result).toBe(false);
      expect(clearCache).not.toHaveBeenCalled();
      expect(await state()).toEqual({});
    });
  });

  describe("recovery of cleared views", () => {
    const view = { id: cipherData.id, name: "decrypted" } as unknown as CipherListView;
    let recoveryUserId: UserId;
    let latest: unknown;
    let sub: Subscription;

    const setStored = (name: string) =>
      stateProvider.singleUser.getFake(recoveryUserId, ENCRYPTED_CIPHERS).nextState({
        [cipherData.id as CipherId]: { ...cipherData, name } as CipherData,
      });

    beforeEach(async () => {
      jest.useFakeTimers();
      recoveryUserId = Utils.newGuid() as UserId;
      keyService.cipherDecryptionKeys$.mockReturnValue(of({} as CipherDecryptionKeys));
      cipherEncryptionService.decryptManyWithFailures.mockResolvedValue([[view], []]);
      setStored("old");
      sub = cipherService.cipherListViews$(recoveryUserId).subscribe((views) => {
        latest = views;
      });
      await jest.advanceTimersByTimeAsync(0);
      cipherEncryptionService.decryptManyWithFailures.mockClear();
    });

    afterEach(() => {
      sub.unsubscribe();
      jest.useRealTimers();
    });

    it("decrypts again when no cipher change follows a clear", async () => {
      await cipherService.clearCache(recoveryUserId);
      expect(latest).toBeNull();

      await jest.advanceTimersByTimeAsync(CLEARED_VIEWS_RECOVERY_MS);

      expect(latest).toEqual([view]);
      expect(cipherEncryptionService.decryptManyWithFailures).toHaveBeenCalledTimes(1);
    });

    it("decrypts once when a cipher change follows a clear", async () => {
      await cipherService.clearCache(recoveryUserId);
      setStored("new");

      await jest.advanceTimersByTimeAsync(CLEARED_VIEWS_RECOVERY_MS);

      expect(latest).toEqual([view]);
      expect(cipherEncryptionService.decryptManyWithFailures).toHaveBeenCalledTimes(1);
    });

    it("keeps the views cleared while the vault is locked", async () => {
      const keys$ = new BehaviorSubject<CipherDecryptionKeys | null>({} as CipherDecryptionKeys);
      keyService.cipherDecryptionKeys$.mockReturnValue(keys$);
      recoveryUserId = Utils.newGuid() as UserId;
      setStored("old");
      sub.unsubscribe();
      sub = cipherService.cipherListViews$(recoveryUserId).subscribe((views) => {
        latest = views;
      });
      await jest.advanceTimersByTimeAsync(0);
      expect(latest).toEqual([view]);

      await cipherService.clearCache(recoveryUserId);
      keys$.next(null);
      await jest.advanceTimersByTimeAsync(CLEARED_VIEWS_RECOVERY_MS);

      expect(latest).toBeNull();
    });
  });

  describe("replace (no upsert)", () => {
    // In order to set up initial state we need to manually update the encrypted state
    // which will result in an emission. All tests will have this baseline emission.
    const TEST_BASELINE_EMISSIONS = 1;

    const makeCipher = (id: string): CipherData =>
      ({
        ...cipherData,
        id,
        name: `Enc ${id}`,
      }) as CipherData;

    const tick = async () => new Promise((r) => setTimeout(r, 0));

    const setEncryptedState = async (data: Record<CipherId, CipherData>, uid = userId) => {
      // Directly set the encrypted state, this will result in a single emission
      await stateProvider.getUser(uid, ENCRYPTED_CIPHERS).update(() => data);
      // match service’s “next tick” behavior so subscribers see it
      await tick();
    };

    it("emits and calls updateEncryptedCipherState when current state is empty and replace({}) is called", async () => {
      // Ensure empty state
      await setEncryptedState({});

      const emissions: Array<Record<CipherId, CipherData>> = [];
      const sub = cipherService.ciphers$(userId).subscribe((v) => emissions.push(v));
      await tick();

      const spy = jest.spyOn<any, any>(cipherService, "updateEncryptedCipherState");

      // Calling replace with empty object MUST still update to trigger init emissions
      await cipherService.replace({}, userId);
      await tick();

      expect(spy).toHaveBeenCalledTimes(1);
      expect(emissions.length).toBeGreaterThanOrEqual(TEST_BASELINE_EMISSIONS + 1);

      sub.unsubscribe();
    });

    it("does NOT emit or call updateEncryptedCipherState when state is non-empty and identical", async () => {
      const A = makeCipher("A");
      await setEncryptedState({ [A.id as CipherId]: A });

      const emissions: Array<Record<CipherId, CipherData>> = [];
      const sub = cipherService.ciphers$(userId).subscribe((v) => emissions.push(v));
      await tick();

      const spy = jest.spyOn<any, any>(cipherService, "updateEncryptedCipherState");

      // identical snapshot → short-circuit path
      await cipherService.replace({ [A.id as CipherId]: A }, userId);
      await tick();

      expect(spy).not.toHaveBeenCalled();
      expect(emissions.length).toBe(TEST_BASELINE_EMISSIONS);

      sub.unsubscribe();
    });

    it("emits and calls updateEncryptedCipherState when the provided state differs from current", async () => {
      const A = makeCipher("A");
      await setEncryptedState({ [A.id as CipherId]: A });

      const emissions: Array<Record<CipherId, CipherData>> = [];
      const sub = cipherService.ciphers$(userId).subscribe((v) => emissions.push(v));
      await tick();

      const spy = jest.spyOn<any, any>(cipherService, "updateEncryptedCipherState");

      const B = makeCipher("B");
      await cipherService.replace({ [B.id as CipherId]: B }, userId);
      await tick();

      expect(spy).toHaveBeenCalledTimes(1);

      expect(emissions.length).toBeGreaterThanOrEqual(TEST_BASELINE_EMISSIONS + 1);

      sub.unsubscribe();
    });
  });

  describe("getAllDecrypted (SDK path) localData hydration", () => {
    beforeEach(() => {});

    it("re-attaches localData to SDK-decrypted ciphers", async () => {
      const cipherId = "test-cipher-id" as CipherId;
      const testLocalData = {
        lastLaunched: Date.now().valueOf(),
        lastUsedDate: Date.now().valueOf() - 1000,
      };
      jest.spyOn(cipherService, "localData$").mockReturnValue(of({ [cipherId]: testLocalData }));

      const sdkView = new CipherView();
      sdkView.id = cipherId;
      sdkView.localData = undefined;
      jest
        .spyOn(cipherService, "ciphers$")
        .mockReturnValue(of({ [cipherId]: { ...cipherData, id: cipherId } }));
      cipherEncryptionService.decrypt.mockResolvedValue(sdkView);

      const [result] = await cipherService.getAllDecrypted(userId);

      expect(result.localData).toEqual(testLocalData);
    });

    it("still returns ciphers when localData retrieval fails", async () => {
      const cipherId = "test-cipher-id" as CipherId;
      jest
        .spyOn(cipherService, "localData$")
        .mockReturnValue(throwError(() => new Error("localData unavailable")));

      const sdkView = new CipherView();
      sdkView.id = cipherId;
      jest
        .spyOn(cipherService, "ciphers$")
        .mockReturnValue(of({ [cipherId]: { ...cipherData, id: cipherId } }));
      cipherEncryptionService.decrypt.mockResolvedValue(sdkView);

      const result = await cipherService.getAllDecrypted(userId);

      expect(result).toHaveLength(1);
      expect(result[0].id).toBe(cipherId);
    });
  });

  describe("decrypting only the ciphers needed", () => {
    const otherId = "other-cipher-id" as CipherId;
    const id = cipherData.id as CipherId;
    const viewOf = (viewId: string, partial = false) =>
      Object.assign(new CipherView(), { id: viewId, partial });

    beforeEach(() => {
      stateProvider.singleUser.getFake(mockUserId, ENCRYPTED_CIPHERS).nextState({
        [id]: cipherData,
        [otherId]: { ...cipherData, id: otherId },
      } as Record<CipherId, CipherData>);
      keyService.cipherDecryptionKeys$.mockReturnValue(of({} as CipherDecryptionKeys));
      (cipherService as any).cipherListViewsIncludingRestricted$ = jest
        .fn()
        .mockReturnValue(of([{ id }, { id: otherId }]));
    });

    it("getAllDecryptedForUrl fully decrypts the matching ciphers only, never the whole vault", async () => {
      jest.spyOn(cipherService, "filterCiphersForUrl").mockResolvedValue([{ id } as any]);
      cipherEncryptionService.decryptManyLegacy.mockResolvedValue([[viewOf(id)], []]);
      const wholeVault = jest.spyOn(cipherService as any, "getAllDecryptedIncludingRestricted");

      const result = await cipherService.getAllDecryptedForUrl("https://example.com", mockUserId);

      const [decrypted] = cipherEncryptionService.decryptManyLegacy.mock.calls[0];
      expect(decrypted.map((cipher) => cipher.id)).toEqual([id]);
      expect(result.map((cipher) => cipher.id)).toEqual([id]);
      expect(wholeVault).not.toHaveBeenCalled();
    });

    it("getAllDecryptedForIds keeps the requested order and drops partial ciphers", async () => {
      cipherEncryptionService.decryptManyLegacy.mockResolvedValue([
        [viewOf(id, true), viewOf(otherId)],
        [],
      ]);

      const result = await cipherService.getAllDecryptedForIds(mockUserId, [otherId, id]);

      expect(result.map((cipher) => cipher.id)).toEqual([otherId]);
    });
  });

  describe("decryptByIds", () => {
    const otherId = "other-cipher-id" as CipherId;
    const id = cipherData.id as CipherId;
    const viewOf = (viewId: string, partial = false) =>
      Object.assign(new CipherView(), { id: viewId, partial });
    const decryptedIds = () =>
      cipherEncryptionService.decryptManyFullWithFailures.mock.calls[0][0].map(
        (cipher) => cipher.id,
      );

    beforeEach(() => {
      stateProvider.singleUser.getFake(mockUserId, ENCRYPTED_CIPHERS).nextState({
        [id]: cipherData,
        [otherId]: { ...cipherData, id: otherId },
      } as Record<CipherId, CipherData>);
      stateProvider.singleUser.getFake(mockUserId, LOCAL_DATA_KEY).nextState({});
      keyService.cipherDecryptionKeys$.mockReturnValue(of({} as CipherDecryptionKeys));
    });

    it("returns the decrypted ciphers in the requested order", async () => {
      cipherEncryptionService.decryptManyFullWithFailures.mockResolvedValue([
        [viewOf(id), viewOf(otherId)],
        [],
      ]);

      const result = await cipherService.decryptByIds(mockUserId, [otherId, id]);

      expect(result.map((cipher) => cipher.id)).toEqual([otherId, id]);
    });

    it("decrypts only the requested ciphers and skips missing ids", async () => {
      cipherEncryptionService.decryptManyFullWithFailures.mockResolvedValue([[viewOf(id)], []]);

      const result = await cipherService.decryptByIds(mockUserId, [id, "missing-id"]);

      expect(decryptedIds()).toEqual([id]);
      expect(result.map((cipher) => cipher.id)).toEqual([id]);
    });

    it("omits ciphers that fail to decrypt and logs only the failure count", async () => {
      const failed = new Cipher({ ...cipherData, id: otherId });
      cipherEncryptionService.decryptManyFullWithFailures.mockResolvedValue([
        [viewOf(id)],
        [failed],
      ]);

      const result = await cipherService.decryptByIds(mockUserId, [id, otherId]);

      expect(result.map((cipher) => cipher.id)).toEqual([id]);
      expect(logService.warning).toHaveBeenCalledWith("Failed to decrypt 1 requested ciphers.");
    });

    it("keeps the ciphers' localData", async () => {
      const lastUsedDate = Date.now();
      stateProvider.singleUser
        .getFake(mockUserId, LOCAL_DATA_KEY)
        .nextState({ [id]: { lastUsedDate } } as Record<CipherId, LocalData>);
      cipherEncryptionService.decryptManyFullWithFailures.mockResolvedValue([[viewOf(id)], []]);

      const [result] = await cipherService.decryptByIds(mockUserId, [id]);

      expect(result.localData).toEqual({ lastUsedDate });
    });

    it("makes no SDK call when no ids are requested", async () => {
      const result = await cipherService.decryptByIds(mockUserId, []);

      expect(result).toEqual([]);
      expect(cipherEncryptionService.decryptManyFullWithFailures).not.toHaveBeenCalled();
    });

    it("does not filter restricted ciphers", async () => {
      cipherEncryptionService.decryptManyFullWithFailures.mockResolvedValue([
        [viewOf(id, true)],
        [],
      ]);

      const result = await cipherService.decryptByIds(mockUserId, [id]);

      expect(result.map((cipher) => cipher.id)).toEqual([id]);
    });

    it("excludes ciphers with no key for their org before calling into the SDK", async () => {
      const missingOrgId = "5ff8c0b2-1d3e-4f8c-9b2d-1d3e4f8c0b29" as OrganizationId;
      stateProvider.singleUser.getFake(mockUserId, ENCRYPTED_CIPHERS).nextState({
        [id]: cipherData,
        [otherId]: { ...cipherData, id: otherId, organizationId: missingOrgId },
      } as Record<CipherId, CipherData>);
      keyService.cipherDecryptionKeys$.mockReturnValue(
        of({ orgKeys: { [orgId]: makeSymmetricCryptoKey(32) as OrgKey } } as CipherDecryptionKeys),
      );
      cipherEncryptionService.decryptManyFullWithFailures.mockResolvedValue([[viewOf(id)], []]);

      await cipherService.decryptByIds(mockUserId, [id, otherId]);

      expect(decryptedIds()).toEqual([id]);
    });

    it("makes no SDK call when every requested cipher is missing its org key", async () => {
      keyService.cipherDecryptionKeys$.mockReturnValue(
        of({ orgKeys: {} } as unknown as CipherDecryptionKeys),
      );

      const result = await cipherService.decryptByIds(mockUserId, [id]);

      expect(result).toEqual([]);
      expect(cipherEncryptionService.decryptManyFullWithFailures).not.toHaveBeenCalled();
    });
  });

  describe("getCipherForUrl localData freshness", () => {
    beforeEach(() => {
      Object.defineProperty(autofillSettingsService, "autofillOnPageLoadDefault$", {
        value: of(true),
        writable: true,
      });
    });

    it("re-hydrates localData at call time so the launch flow selects the correct cipher", async () => {
      const cipherId = "test-cipher-id" as CipherId;
      const freshLocalData = {
        lastLaunched: Date.now().valueOf(),
        lastUsedDate: Date.now().valueOf() - 1000,
      };
      jest.spyOn(cipherService, "localData$").mockReturnValue(of({ [cipherId]: freshLocalData }));

      // Simulate a view whose localData has not yet propagated through cipherViews$.
      const staleView = new CipherView();
      staleView.id = cipherId;
      staleView.localData = null;
      jest.spyOn(cipherService, "getAllDecryptedForUrl").mockResolvedValue([staleView]);

      const result = await cipherService.getLastLaunchedForUrl("https://example.com", userId, true);

      expect(result.localData).toEqual(freshLocalData);
    });
  });

  describe("keyboard shortcut rotation for a URL", () => {
    const url = "https://example.com";
    const login = (id: string, lastUsedDate: number) =>
      Object.assign(new CipherView(), { id: id as CipherId, localData: { lastUsedDate } });

    beforeEach(() => {
      jest.useFakeTimers();
      // Sorted by last use, most recent first: "a", "b", "c".
      jest
        .spyOn(cipherService, "getAllDecryptedForUrl")
        .mockResolvedValue([login("c", 1), login("a", 3), login("b", 2)]);
      jest.spyOn(cipherService, "localData$").mockReturnValue(of({}));
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    const fillNext = async () => {
      const cipher = await cipherService.getNextCipherForUrl(url, userId);
      cipherService.updateLastUsedIndexForUrl(url);
      return cipher.id;
    };
    const fillPrevious = async () => {
      const cipher = await cipherService.getPreviousCipherForUrl(url, userId);
      cipherService.updateLastUsedIndexToPreviousForUrl(url);
      return cipher?.id;
    };

    it("goes back through the logins the forward rotation filled", async () => {
      const picked = [await fillNext(), await fillNext(), await fillPrevious(), await fillNext()];

      expect(picked).toEqual(["a", "b", "a", "b"]);
    });

    it("starts the reverse rotation at the least recently used login", async () => {
      const picked = [await fillPrevious(), await fillPrevious(), await fillPrevious()];

      expect(picked).toEqual(["c", "b", "a"]);
    });

    it("restarts the reverse rotation once the rotation expires, like the forward one", async () => {
      await fillNext();
      await fillNext();

      jest.advanceTimersByTime(3000);

      expect(await fillPrevious()).toBe("c");
    });

    it("returns null when no login matches the URL", async () => {
      jest.spyOn(cipherService, "getAllDecryptedForUrl").mockResolvedValue([]);

      expect(await cipherService.getPreviousCipherForUrl(url, userId)).toBeNull();
    });
  });

  describe("saveCollectionsWithServerAdmin()", () => {
    const collectionIds = ["col-id-1", "col-id-2"];
    let cipher: Cipher;

    beforeEach(() => {
      cipher = new Cipher(cipherData);
      cipher.collectionIds = collectionIds;
    });

    it("should delegate to cipherSdkService", async () => {
      const sdkCipherView = new CipherView(cipher);
      const encryptedCipher = new Cipher(cipherData);

      jest
        .spyOn(cipherSdkService, "saveCollectionsWithServerAdmin")
        .mockResolvedValue(sdkCipherView);
      cipherEncryptionService.encrypt.mockResolvedValue({
        cipher: encryptedCipher,
        encryptedFor: mockUserId,
      });
      const clearCacheSpy = jest.spyOn(cipherService as any, "clearCache");

      const result = await cipherService.saveCollectionsWithServerAdmin(cipher);

      expect(cipherSdkService.saveCollectionsWithServerAdmin).toHaveBeenCalledWith(
        cipher.id,
        collectionIds,
        mockUserId,
      );
      expect(clearCacheSpy).toHaveBeenCalledWith(mockUserId);
      expect(cipherEncryptionService.encrypt).toHaveBeenCalledWith(sdkCipherView, mockUserId);
      expect(result).toBe(encryptedCipher);
    });

    it("returns the input cipher without encrypting when the result is restricted", async () => {
      const restrictedView = new CipherView(cipher);
      restrictedView.partial = true;

      jest
        .spyOn(cipherSdkService, "saveCollectionsWithServerAdmin")
        .mockResolvedValue(restrictedView);

      const result = await cipherService.saveCollectionsWithServerAdmin(cipher);

      expect(cipherEncryptionService.encrypt).not.toHaveBeenCalled();
      expect(result).toBe(cipher);
    });
  });

  describe("saveCollectionsWithServer()", () => {
    const collectionIds = ["col-id-1", "col-id-2"];
    let cipher: Cipher;

    beforeEach(() => {
      cipher = new Cipher(cipherData);
      cipher.collectionIds = collectionIds;
    });

    it("should delegate to cipherSdkService", async () => {
      const sdkCipherView = new CipherView(cipher);
      const encryptedCipher = new Cipher(cipherData);

      jest.spyOn(cipherSdkService, "saveCollectionsWithServer").mockResolvedValue(sdkCipherView);
      cipherEncryptionService.encrypt.mockResolvedValue({
        cipher: encryptedCipher,
        encryptedFor: mockUserId,
      });
      const clearCacheSpy = jest.spyOn(cipherService as any, "clearCache");

      const result = await cipherService.saveCollectionsWithServer(cipher, mockUserId);

      expect(cipherSdkService.saveCollectionsWithServer).toHaveBeenCalledWith(
        cipher.id,
        collectionIds,
        mockUserId,
      );
      expect(clearCacheSpy).toHaveBeenCalledWith(mockUserId);
      expect(cipherEncryptionService.encrypt).toHaveBeenCalledWith(sdkCipherView, mockUserId);
      expect(result).toBe(encryptedCipher);
    });

    it("should delete the cipher locally and return undefined when it is no longer available", async () => {
      jest.spyOn(cipherSdkService, "saveCollectionsWithServer").mockResolvedValue(undefined);
      const deleteSpy = jest.spyOn(cipherService, "delete").mockResolvedValue(undefined);

      const result = await cipherService.saveCollectionsWithServer(cipher, mockUserId);

      expect(deleteSpy).toHaveBeenCalledWith(cipher.id, mockUserId);
      expect(cipherEncryptionService.encrypt).not.toHaveBeenCalled();
      expect(result).toBeUndefined();
    });

    it("returns the stored cipher without encrypting when the result is restricted", async () => {
      const restrictedView = new CipherView(cipher);
      restrictedView.partial = true;
      const storedCipher = new Cipher(cipherData);

      jest.spyOn(cipherSdkService, "saveCollectionsWithServer").mockResolvedValue(restrictedView);
      const getSpy = jest.spyOn(cipherService, "get").mockResolvedValue(storedCipher);

      const result = await cipherService.saveCollectionsWithServer(cipher, mockUserId);

      expect(getSpy).toHaveBeenCalledWith(cipher.id, mockUserId);
      expect(cipherEncryptionService.encrypt).not.toHaveBeenCalled();
      expect(result).toBe(storedCipher);
    });
  });

  // Local writes for one account must not clear another account's decrypted views: nothing would
  // decrypt them again until that account's ciphers change.
  describe("cipher views of the active account after a local write for another account", () => {
    const otherUserId = "OtherUserId" as UserId;
    const view = new CipherView(new Cipher(cipherData));
    let decrypt: jest.SpyInstance;
    let emitted: unknown[];
    let subscription: Subscription;

    beforeEach(async () => {
      for (const id of [mockUserId, otherUserId]) {
        stateProvider.singleUser
          .getFake(id, ENCRYPTED_CIPHERS)
          .nextState({ [cipherData.id]: cipherData } as Record<CipherId, CipherData>);
      }
      keyService.cipherDecryptionKeys$.mockReturnValue(of({} as CipherDecryptionKeys));
      decrypt = jest
        .spyOn(cipherService as any, "getAllDecryptedIncludingRestricted")
        .mockResolvedValue([view]);

      emitted = [];
      subscription = cipherService
        .cipherViews$(mockUserId)
        .subscribe((views) => emitted.push(views));
      await new Promise((resolve) => setTimeout(resolve));
      expect(emitted.at(-1)).toEqual([view]);
    });

    afterEach(() => {
      subscription.unsubscribe();
    });

    it.each([
      ["delete", () => cipherService.delete(cipherData.id, otherUserId)],
      ["softDelete", () => cipherService.softDelete(cipherData.id, otherUserId)],
      [
        "restore",
        () =>
          cipherService.restore(
            { id: cipherData.id, revisionDate: cipherData.revisionDate },
            otherUserId,
          ),
      ],
    ])("keeps the views after %s for another account", async (_, write) => {
      await write();
      await new Promise((resolve) => setTimeout(resolve));

      expect(emitted.at(-1)).toEqual([view]);
      expect(decrypt).toHaveBeenCalledTimes(1);
    });
  });

  // chrome.storage in the extension emits nothing when a write stores an identical value.
  describe("list views after a local write that storage does not report", () => {
    const listView = { id: cipherData.id, partial: false } as unknown as CipherListView;
    const same = () => Object.assign(new CipherData(), cipherData);
    const stored = () => ({ [cipherData.id]: same() }) as Record<CipherId, CipherData>;
    const changed = () => Object.assign(new CipherData(), { ...cipherData, name: "Changed" });
    const tick = () => new Promise((resolve) => setTimeout(resolve));
    // `upsert` and `replace` skip data that is already stored, so call their shared write directly.
    const writeSame = () =>
      (cipherService as any).updateEncryptedCipherState(() => stored(), mockUserId);

    let fakeState: FakeSingleUserState<Record<CipherId, CipherData>>;
    let update: jest.SpyInstance;
    let decrypt: jest.SpyInstance;
    let emitted: unknown[];
    let subscription: Subscription;

    beforeEach(async () => {
      fakeState = stateProvider.singleUser.getFake(mockUserId, ENCRYPTED_CIPHERS);
      fakeState.nextState(stored());
      update = jest.spyOn(fakeState, "update").mockImplementation(async (configure) => {
        const current = await firstValueFrom(fakeState.state$);
        const before = JSON.stringify(current);
        const next = configure(current, undefined);
        if (JSON.stringify(next) !== before) {
          fakeState.nextState(next);
        }
        return next;
      });
      keyService.cipherDecryptionKeys$.mockReturnValue(of({} as CipherDecryptionKeys));
      decrypt = jest
        .spyOn(cipherService as any, "decryptCiphersWithSdk")
        .mockResolvedValue([[listView], []]);

      emitted = [];
      subscription = cipherService
        .cipherListViewsIncludingRestricted$(mockUserId)
        .subscribe((views) => emitted.push(views));
      await tick();
      expect(emitted).toEqual([[listView]]);
    });

    afterEach(() => {
      subscription.unsubscribe();
      update.mockRestore();
    });

    it("decrypts again after an identical write", async () => {
      await writeSame();
      await tick();

      expect(emitted).toEqual([[listView], null, [listView]]);
      expect(decrypt).toHaveBeenCalledTimes(2);
    });

    it("decrypts once after a write that changes the ciphers", async () => {
      const redecrypt = jest.spyOn((cipherService as any).redecryptCipherViewsForUser$, "next");

      await cipherService.upsert(changed(), mockUserId);
      await tick();

      expect(emitted).toEqual([[listView], null, [listView]]);
      expect(decrypt).toHaveBeenCalledTimes(2);
      expect(redecrypt).not.toHaveBeenCalled();
    });

    it("decrypts again after overlapping identical writes", async () => {
      await Promise.all([writeSame(), writeSame()]);
      await tick();

      expect(update).toHaveBeenCalledTimes(2);
      expect(emitted.at(-1)).toEqual([listView]);
    });

    it("decrypts the ciphers of another write that storage reports during an identical write", async () => {
      const redecrypt = jest.spyOn((cipherService as any).redecryptCipherViewsForUser$, "next");
      update.mockImplementationOnce(async (configure) => {
        const current = await firstValueFrom(fakeState.state$);
        // Another write stores changed ciphers while this write stores identical ones.
        fakeState.nextState({ [cipherData.id]: changed() } as Record<CipherId, CipherData>);
        return configure(current, undefined);
      });

      await writeSame();
      await tick();

      expect(redecrypt).not.toHaveBeenCalled();
      expect(emitted).toEqual([[listView], null, [listView]]);
      expect(decrypt).toHaveBeenCalledTimes(2);
      expect(decrypt.mock.lastCall[0][0].name.encryptedString).toBe("Changed");
    });

    it("keeps the error of a failed write and stops watching the state", async () => {
      const redecrypt = jest.spyOn((cipherService as any).redecryptCipherViewsForUser$, "next");
      const state$ = fakeState.state$;
      let watchers = 0;
      fakeState.state$ = new Observable((subscriber) => {
        watchers++;
        const inner = state$.subscribe(subscriber);
        return () => {
          watchers--;
          inner.unsubscribe();
        };
      });
      update.mockRejectedValueOnce(new Error("storage error"));

      try {
        await expect(cipherService.upsert(changed(), mockUserId)).rejects.toThrow("storage error");
      } finally {
        fakeState.state$ = state$;
      }

      expect(watchers).toBe(0);
      expect(redecrypt).not.toHaveBeenCalled();
    });
  });
});
