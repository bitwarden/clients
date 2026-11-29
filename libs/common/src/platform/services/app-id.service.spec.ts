import { mock } from "jest-mock-extended";

import {
  InMemoryVaultStorage,
  VaultStorageAdapter,
  VaultStorageError,
  VaultStorageErrorCode,
} from "@bitwarden/storage-core";

import { FakeStorageService } from "../../../spec";
import { LogService } from "../abstractions/log.service";
import { Utils } from "../misc/utils";

import { ANONYMOUS_APP_ID_KEY, APP_ID_KEY, AppIdService } from "./app-id.service";

describe("AppIdService", () => {
  let vaultStorage: InMemoryVaultStorage;
  let sut: AppIdService;

  beforeEach(() => {
    vaultStorage = new InMemoryVaultStorage();
    sut = new AppIdService(vaultStorage, mock<LogService>());
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe.each([
    { method: "getAppId" as const, key: APP_ID_KEY },
    { method: "getAnonymousAppId" as const, key: ANONYMOUS_APP_ID_KEY },
  ])("$method", ({ method, key }) => {
    it("returns the existing id when it exists", async () => {
      await vaultStorage.save(key, "existingAppId");

      const appId = await sut[method]();

      expect(appId).toBe("existingAppId");
    });

    it("does not write when the id already exists", async () => {
      await vaultStorage.save(key, "existingAppId");
      const save = jest.spyOn(vaultStorage, "save");

      await sut[method]();

      expect(save).not.toHaveBeenCalled();
    });

    it("returns a new guid when no id is stored", async () => {
      const appId = await sut[method]();

      expect(appId).toMatch(Utils.guidRegex);
    });

    it("stores the new guid when no id is stored", async () => {
      const appId = await sut[method]();

      expect(await vaultStorage.get(key)).toBe(appId);
    });

    it("returns the same id on later calls", async () => {
      const first = await sut[method]();
      const second = await sut[method]();

      expect(second).toBe(first);
    });

    it("rejects without creating an id when the read fails", async () => {
      await vaultStorage.save(key, "existingAppId");
      const save = jest.spyOn(vaultStorage, "save");
      vaultStorage.failNext("get", VaultStorageErrorCode.Unavailable, key);

      await expect(sut[method]()).rejects.toMatchObject({
        name: "VaultStorageError",
        code: VaultStorageErrorCode.Unavailable,
      });

      expect(save).not.toHaveBeenCalled();
      expect(await vaultStorage.get(key)).toBe("existingAppId");
    });

    it("rejects when the new id cannot be stored", async () => {
      vaultStorage.failNext("save", VaultStorageErrorCode.QuotaExceeded, key);

      await expect(sut[method]()).rejects.toBeInstanceOf(VaultStorageError);

      expect(await vaultStorage.has(key)).toBe(false);
    });
  });

  describe("over a client's existing storage service", () => {
    let existingStorage: FakeStorageService;

    beforeEach(() => {
      existingStorage = new FakeStorageService();
      sut = new AppIdService(new VaultStorageAdapter(existingStorage), mock<LogService>());
    });

    it("reads an id that was stored before the contract was used", async () => {
      existingStorage.internalUpdateStore({ [APP_ID_KEY]: "existingAppId" });

      expect(await sut.getAppId()).toBe("existingAppId");
    });

    it.each([null, undefined])("creates an id when the stored value is %s", async (value) => {
      existingStorage.internalUpdateStore({ [APP_ID_KEY]: value });

      const appId = await sut.getAppId();

      expect(appId).toMatch(Utils.guidRegex);
    });

    it("stores a new id under the same key and in the same format", async () => {
      const appId = await sut.getAppId();

      expect(await existingStorage.get(APP_ID_KEY)).toBe(appId);
    });
  });
});
