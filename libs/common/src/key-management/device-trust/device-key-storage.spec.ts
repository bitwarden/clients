import { mock } from "jest-mock-extended";
import { firstValueFrom } from "rxjs";

// eslint-disable-next-line no-restricted-imports
import { CsprngArray, SymmetricCryptoKey } from "@bitwarden/legacy-crypto";

import { mockAccountServiceWith } from "../../../spec/fake-account-service";
import { FakeStateProvider } from "../../../spec/fake-state-provider";
import { PlatformUtilsService } from "../../platform/abstractions/platform-utils.service";
import { AbstractStorageService } from "../../platform/abstractions/storage.service";
import { StorageLocation } from "../../platform/enums";
import { UserId } from "../../types/guid";
import { DeviceKey } from "../../types/key";

import { DEVICE_KEY, DeviceKeyStorage } from "./device-key-storage";

describe("DeviceKeyStorage", () => {
  const userId = "00000000-0000-0000-0000-000000000001" as UserId;
  const secureStorageKey = `${userId}_deviceKey`;
  const secureStorageOptions = {
    storageLocation: StorageLocation.Disk,
    useSecureStorage: true,
    userId,
  };
  const deviceKey = new SymmetricCryptoKey(new Uint8Array(64) as CsprngArray) as DeviceKey;

  let platformUtilsService: ReturnType<typeof mock<PlatformUtilsService>>;
  let secureStorageService: ReturnType<typeof mock<AbstractStorageService>>;
  let stateProvider: FakeStateProvider;

  function createStorage(secureStorageSupported: boolean): DeviceKeyStorage {
    platformUtilsService.supportsSecureStorage.mockReturnValue(secureStorageSupported);
    return new DeviceKeyStorage(platformUtilsService, secureStorageService, stateProvider);
  }

  beforeEach(() => {
    platformUtilsService = mock<PlatformUtilsService>();
    secureStorageService = mock<AbstractStorageService>();
    stateProvider = new FakeStateProvider(mockAccountServiceWith(userId));
  });

  describe("without secure storage", () => {
    it("saves the device key to state", async () => {
      await createStorage(false).set(userId, deviceKey);

      expect(stateProvider.mock.setUserState).toHaveBeenCalledWith(
        DEVICE_KEY,
        deviceKey.toJSON(),
        userId,
      );
      expect(secureStorageService.save).not.toHaveBeenCalled();
    });

    it("reads the device key from state", async () => {
      await stateProvider.setUserState(DEVICE_KEY, deviceKey, userId);

      expect(await createStorage(false).get(userId)).toEqual(deviceKey);
      expect(secureStorageService.get).not.toHaveBeenCalled();
    });

    it("returns null when no device key is stored", async () => {
      expect(await createStorage(false).get(userId)).toBeNull();
    });

    it("clears the device key from state", async () => {
      await stateProvider.setUserState(DEVICE_KEY, deviceKey, userId);

      await createStorage(false).clear(userId);

      expect(await firstValueFrom(stateProvider.getUserState$(DEVICE_KEY, userId))).toBeNull();
    });
  });

  describe("with secure storage", () => {
    it("saves the device key to secure storage", async () => {
      await createStorage(true).set(userId, deviceKey);

      expect(secureStorageService.save).toHaveBeenCalledWith(
        secureStorageKey,
        deviceKey,
        secureStorageOptions,
      );
    });

    it("reads the device key from secure storage", async () => {
      secureStorageService.get.mockResolvedValue(deviceKey.toJSON());

      expect(await createStorage(true).get(userId)).toEqual(deviceKey);
    });

    it("returns null when no device key is stored", async () => {
      secureStorageService.get.mockResolvedValue(null);

      expect(await createStorage(true).get(userId)).toBeNull();
    });

    it("removes the device key from secure storage", async () => {
      await createStorage(true).clear(userId);

      expect(secureStorageService.remove).toHaveBeenCalledWith(
        secureStorageKey,
        secureStorageOptions,
      );
    });
  });
});
