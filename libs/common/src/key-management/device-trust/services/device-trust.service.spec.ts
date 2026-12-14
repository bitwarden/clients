import { mock } from "jest-mock-extended";
import { BehaviorSubject, firstValueFrom } from "rxjs";

// This import has been flagged as unallowed for this class. It may be involved in a circular dependency loop.
// eslint-disable-next-line no-restricted-imports
import {
  UserDecryptionOptionsServiceAbstraction,
  UserDecryptionOptions,
} from "@bitwarden/auth/common";
// eslint-disable-next-line no-restricted-imports
import { SymmetricCryptoKey } from "@bitwarden/legacy-crypto";

import { mockAccountServiceWith } from "../../../../spec/fake-account-service";
import { FakeStateProvider } from "../../../../spec/fake-state-provider";
import { PlatformUtilsService } from "../../../platform/abstractions/platform-utils.service";
import { AbstractStorageService } from "../../../platform/abstractions/storage.service";
import { Utils } from "../../../platform/misc/utils";
import { MockSdkService } from "../../../platform/spec/mock-sdk.service";
import { UserId } from "../../../types/guid";
import { DeviceKey } from "../../../types/key";
import { DeviceKeyStorage } from "../device-key-storage";

import { DeviceTrustService } from "./device-trust.service.implementation";

describe("DeviceTrustService", () => {
  const mockUserId = Utils.newGuid() as UserId;

  const userDecryptionOptionsService = mock<UserDecryptionOptionsServiceAbstraction>();
  const platformUtilsService = mock<PlatformUtilsService>();

  let sdkService: MockSdkService;
  let deviceKeyStorage: DeviceKeyStorage;
  let deviceTrustService: DeviceTrustService;

  beforeEach(() => {
    jest.clearAllMocks();

    const accountService = mockAccountServiceWith(mockUserId);
    const stateProvider = new FakeStateProvider(accountService);
    platformUtilsService.supportsSecureStorage.mockReturnValue(false);
    deviceKeyStorage = new DeviceKeyStorage(
      platformUtilsService,
      mock<AbstractStorageService>(),
      stateProvider,
    );
    sdkService = new MockSdkService();

    deviceTrustService = new DeviceTrustService(
      deviceKeyStorage,
      userDecryptionOptionsService,
      accountService,
      sdkService,
    );
  });

  describe("supportsDeviceTrustByUserId$", () => {
    it("returns true when the user has a trusted device decryption option", async () => {
      const options = new UserDecryptionOptions();
      options.trustedDeviceOption = {
        hasAdminApproval: false,
        hasLoginApprovingDevice: false,
        hasManageResetPasswordPermission: false,
        isTdeOffboarding: false,
      };
      userDecryptionOptionsService.userDecryptionOptionsById$.mockReturnValue(
        new BehaviorSubject(options),
      );

      const result = await firstValueFrom(
        deviceTrustService.supportsDeviceTrustByUserId$(mockUserId),
      );

      expect(result).toBe(true);
    });

    it("returns false when the user has no trusted device decryption option", async () => {
      const options = new UserDecryptionOptions();
      userDecryptionOptionsService.userDecryptionOptionsById$.mockReturnValue(
        new BehaviorSubject(options),
      );

      const result = await firstValueFrom(
        deviceTrustService.supportsDeviceTrustByUserId$(mockUserId),
      );

      expect(result).toBe(false);
    });
  });

  describe("deviceTrusted$", () => {
    it("emits when a device key is stored", async () => {
      const emitted = firstValueFrom(deviceTrustService.deviceTrusted$);

      const deviceKey = new SymmetricCryptoKey(new Uint8Array(64)) as DeviceKey;
      await deviceKeyStorage.set(mockUserId, deviceKey);

      await expect(emitted).resolves.toBeUndefined();
    });
  });

  describe("getShouldTrustDevice", () => {
    it.each([
      ["Trust", true],
      ["DontTrust", false],
      [undefined, null],
    ] as const)("maps the SDK choice %s to %s", async (choice, expected) => {
      const deviceTrustClient = mockDeviceTrustClient();
      deviceTrustClient.trust_choice.mockResolvedValue(choice);

      const result = await deviceTrustService.getShouldTrustDevice(mockUserId);

      expect(result).toBe(expected);
    });
  });

  describe("setShouldTrustDevice", () => {
    it.each([
      [true, "Trust"],
      [false, "DontTrust"],
    ] as const)("records %s as the SDK choice %s", async (value, choice) => {
      const deviceTrustClient = mockDeviceTrustClient();

      await deviceTrustService.setShouldTrustDevice(mockUserId, value);

      expect(deviceTrustClient.set_trust_choice).toHaveBeenCalledWith(choice);
    });
  });

  describe("recordDeviceTrustLoss", () => {
    it("reports lost trust through the SDK", async () => {
      const deviceTrustClient = mockDeviceTrustClient();

      await deviceTrustService.recordDeviceTrustLoss(mockUserId);

      expect(deviceTrustClient.record_trust_loss).toHaveBeenCalledTimes(1);
    });
  });

  function mockDeviceTrustClient() {
    return sdkService.simulate
      .userLogin(mockUserId)
      .user_crypto_management.mockDeep()
      .device_trust.mockDeep();
  }
});
