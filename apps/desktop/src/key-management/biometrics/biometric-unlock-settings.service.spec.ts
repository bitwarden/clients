import { mock } from "jest-mock-extended";
import { of } from "rxjs";

import { UserDecryptionOptionsServiceAbstraction } from "@bitwarden/auth/common";
import { DeviceType } from "@bitwarden/common/enums";
import { PinServiceAbstraction } from "@bitwarden/common/key-management/pin/pin.service.abstraction";
import { VaultTimeoutSettingsService } from "@bitwarden/common/key-management/vault-timeout";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { UserId } from "@bitwarden/common/types/guid";
import { UserKey } from "@bitwarden/common/types/key";
import { BiometricStateService, BiometricsStatus, KeyService } from "@bitwarden/key-management";
import { AutoUnlockService } from "@bitwarden/unlock";

import { BiometricUnlockSettingsService } from "./biometric-unlock-settings.service";
import { DesktopBiometricsService } from "./desktop.biometrics.service";

const WINDOWS_AND_LINUX = [DeviceType.WindowsDesktop, DeviceType.LinuxDesktop];

describe("BiometricUnlockSettingsService", () => {
  const userId = "00000000-0000-0000-0000-000000000000" as UserId;
  const userKey = { keyB64: "user-key" } as unknown as UserKey;

  const keyService = mock<KeyService>();
  const biometricsService = mock<DesktopBiometricsService>();
  const biometricStateService = mock<BiometricStateService>();
  const autoUnlockService = mock<AutoUnlockService>();
  const vaultTimeoutSettingsService = mock<VaultTimeoutSettingsService>();
  const pinService = mock<PinServiceAbstraction>();
  const userDecryptionOptionsService = mock<UserDecryptionOptionsServiceAbstraction>();
  const platformUtilsService = mock<PlatformUtilsService>();
  let sut: BiometricUnlockSettingsService;

  const onDevice = (device: DeviceType) => platformUtilsService.getDevice.mockReturnValue(device);
  const hasMasterPassword = (value: boolean) =>
    userDecryptionOptionsService.hasMasterPasswordById$.mockReturnValue(of(value));

  /** Records the order of key storage calls and the final status check. */
  const recordCalls = () => {
    const calls: string[] = [];
    biometricsService.deleteBiometricUnlockKeyForUser.mockImplementation(async () => {
      calls.push("delete");
    });
    biometricsService.setBiometricProtectedUnlockKeyForUser.mockImplementation(async () => {
      calls.push("store");
    });
    biometricsService.enrollPersistent.mockImplementation(async () => {
      calls.push("enroll");
    });
    biometricsService.getBiometricsStatusForUser.mockImplementation(async () => {
      calls.push("status");
      return BiometricsStatus.Available;
    });
    return calls;
  };

  beforeEach(() => {
    jest.resetAllMocks();
    keyService.userKey$.mockReturnValue(of(userKey));
    biometricsService.canEnableBiometricUnlock.mockResolvedValue(true);
    biometricsService.getBiometricsStatusForUser.mockResolvedValue(BiometricsStatus.Available);
    biometricsService.hasPersistentKey.mockResolvedValue(false);
    vaultTimeoutSettingsService.isBiometricLockSet.mockResolvedValue(true);
    pinService.isPinSet.mockResolvedValue(false);
    hasMasterPassword(true);
    onDevice(DeviceType.MacOsDesktop);
    sut = new BiometricUnlockSettingsService(
      keyService,
      biometricsService,
      biometricStateService,
      autoUnlockService,
      vaultTimeoutSettingsService,
      pinService,
      userDecryptionOptionsService,
      platformUtilsService,
    );
  });

  describe("getSettings", () => {
    it.each([true, false])("reads the stored settings, persistent key: %s", async (persistent) => {
      biometricsService.hasPersistentKey.mockResolvedValue(persistent);
      biometricStateService.promptAutomatically$.mockReturnValue(of(true));

      await expect(sut.getSettings(userId)).resolves.toEqual({
        biometric: true,
        requireMasterPasswordOnAppRestart: !persistent,
        autoPromptBiometrics: true,
      });
    });
  });

  describe("setUpIfNeeded", () => {
    it.each([
      [BiometricsStatus.Available, "ready", false],
      [BiometricsStatus.AutoSetupNeeded, "ready", true],
      [BiometricsStatus.ManualSetupNeeded, "manualSetupNeeded", false],
    ])("with status %s returns %s, setting up: %s", async (status, outcome, setsUp) => {
      biometricsService.getBiometricsStatus.mockResolvedValue(status);

      await expect(sut.setUpIfNeeded()).resolves.toBe(outcome);
      expect(biometricsService.setupBiometrics).toHaveBeenCalledTimes(setsUp ? 1 : 0);
    });
  });

  describe("enable", () => {
    it("turns biometric unlock off instead when biometrics aren't supported", async () => {
      biometricsService.canEnableBiometricUnlock.mockResolvedValue(false);

      await expect(sut.enable(userId)).resolves.toBeUndefined();

      expect(biometricStateService.setBiometricUnlockEnabled).toHaveBeenCalledWith(false, userId);
      expect(biometricsService.deleteBiometricUnlockKeyForUser).toHaveBeenCalledWith(userId);
      expect(biometricsService.setBiometricProtectedUnlockKeyForUser).not.toHaveBeenCalled();
    });

    it("turns biometric unlock off and throws when the user is locked", async () => {
      keyService.userKey$.mockReturnValue(of(null));

      await expect(sut.enable(userId)).rejects.toThrow("User key is not available");

      expect(biometricsService.setBiometricProtectedUnlockKeyForUser).not.toHaveBeenCalled();
      expect(biometricStateService.setBiometricUnlockEnabled).toHaveBeenLastCalledWith(
        false,
        userId,
      );
    });

    it.each([BiometricsStatus.UnlockNeeded, BiometricsStatus.HardwareUnavailable])(
      "turns biometric unlock off when the status afterwards is %s",
      async (status) => {
        biometricsService.getBiometricsStatusForUser.mockResolvedValue(status);

        await sut.enable(userId);

        expect(biometricStateService.setBiometricUnlockEnabled).toHaveBeenLastCalledWith(
          false,
          userId,
        );
      },
    );

    describe("on macOS", () => {
      it("stores the key, then enrolls it for after a restart", async () => {
        const calls = recordCalls();

        await expect(sut.enable(userId)).resolves.toBeUndefined();

        expect(biometricStateService.setBiometricUnlockEnabled).toHaveBeenCalledWith(true, userId);
        expect(calls).toEqual(["store", "enroll", "status"]);
        expect(biometricsService.enrollPersistent).toHaveBeenCalledWith(userId, userKey);
        expect(autoUnlockService.refreshAutoUnlockKey).toHaveBeenCalledWith(userId);
      });

      it("keeps biometric unlock on and throws when enrolling fails", async () => {
        const error = new Error("cancelled");
        biometricsService.enrollPersistent.mockRejectedValue(error);

        await expect(sut.enable(userId)).rejects.toBe(error);

        expect(biometricStateService.setBiometricUnlockEnabled).not.toHaveBeenCalledWith(
          false,
          userId,
        );
        expect(autoUnlockService.refreshAutoUnlockKey).toHaveBeenCalledWith(userId);
      });
    });

    describe.each(WINDOWS_AND_LINUX)("on %s", (device) => {
      beforeEach(() => onDevice(device));

      it("turns the automatic prompt off", async () => {
        await sut.enable(userId);

        expect(biometricStateService.setPromptAutomatically).toHaveBeenCalledWith(false, userId);
      });

      it.each([
        { masterPassword: true, pin: false },
        { masterPassword: false, pin: true },
      ])(
        "requires the master password after a restart, master password: $masterPassword, PIN: $pin",
        async ({ masterPassword, pin }) => {
          hasMasterPassword(masterPassword);
          pinService.isPinSet.mockResolvedValue(pin);
          const calls = recordCalls();

          await sut.enable(userId);

          expect(calls).toEqual(["store", "delete", "store", "status"]);
          expect(biometricsService.enrollPersistent).not.toHaveBeenCalled();
        },
      );

      it("enrolls for after a restart when the user has no master password or PIN", async () => {
        hasMasterPassword(false);

        await expect(sut.enable(userId)).resolves.toBeUndefined();

        expect(biometricsService.enrollPersistent).toHaveBeenCalledWith(userId, userKey);
        expect(biometricsService.deleteBiometricUnlockKeyForUser).not.toHaveBeenCalled();
      });

      it("keeps the stored key and throws when enrolling fails", async () => {
        hasMasterPassword(false);
        const error = new Error("cancelled");
        biometricsService.enrollPersistent.mockRejectedValue(error);

        await expect(sut.enable(userId)).rejects.toBe(error);

        expect(biometricsService.setBiometricProtectedUnlockKeyForUser).toHaveBeenCalledWith(
          userId,
          userKey,
        );
      });
    });
  });

  it("disable turns biometric unlock off and deletes the key", async () => {
    await sut.disable(userId);

    expect(biometricStateService.setBiometricUnlockEnabled).toHaveBeenCalledWith(false, userId);
    expect(biometricsService.deleteBiometricUnlockKeyForUser).toHaveBeenCalledWith(userId);
    expect(autoUnlockService.refreshAutoUnlockKey).toHaveBeenCalledWith(userId);
  });

  describe("setRequireMasterPasswordOnAppRestart", () => {
    it("deletes the key and stores it again when required", async () => {
      const calls = recordCalls();

      await expect(sut.setRequireMasterPasswordOnAppRestart(userId, true)).resolves.toBeUndefined();

      expect(calls).toEqual(["delete", "store"]);
    });

    it("turns the automatic prompt off when required", async () => {
      await sut.setRequireMasterPasswordOnAppRestart(userId, true);

      expect(biometricStateService.setPromptAutomatically).toHaveBeenCalledWith(false, userId);
    });

    it("enrolls for after a restart when not required", async () => {
      await expect(
        sut.setRequireMasterPasswordOnAppRestart(userId, false),
      ).resolves.toBeUndefined();

      expect(biometricsService.enrollPersistent).toHaveBeenCalledWith(userId, userKey);
      expect(biometricStateService.setPromptAutomatically).not.toHaveBeenCalled();
    });

    it("leaves an existing enrollment alone when not required", async () => {
      biometricsService.hasPersistentKey.mockResolvedValue(true);

      await sut.setRequireMasterPasswordOnAppRestart(userId, false);

      expect(biometricsService.enrollPersistent).not.toHaveBeenCalled();
    });

    it("throws when enrolling fails", async () => {
      const error = new Error("cancelled");
      biometricsService.enrollPersistent.mockRejectedValue(error);

      await expect(sut.setRequireMasterPasswordOnAppRestart(userId, false)).rejects.toBe(error);
    });
  });

  it("setAutoPrompt saves the automatic prompt", async () => {
    await sut.setAutoPrompt(userId, true);

    expect(biometricStateService.setPromptAutomatically).toHaveBeenCalledWith(true, userId);
  });

  describe("allowUnlockAfterRestartWithoutPin", () => {
    beforeEach(() => hasMasterPassword(false));

    it.each(WINDOWS_AND_LINUX)(
      "on %s enrolls for after a restart when the user has no master password",
      async (device) => {
        onDevice(device);

        await expect(sut.allowUnlockAfterRestartWithoutPin(userId)).resolves.toBeUndefined();

        expect(biometricsService.enrollPersistent).toHaveBeenCalledWith(userId, userKey);
      },
    );

    it("throws when enrolling fails, so the PIN can be kept", async () => {
      onDevice(DeviceType.WindowsDesktop);
      const error = new Error("cancelled");
      biometricsService.enrollPersistent.mockRejectedValue(error);

      await expect(sut.allowUnlockAfterRestartWithoutPin(userId)).rejects.toBe(error);
    });

    it.each([
      { case: "on macOS", device: DeviceType.MacOsDesktop, arrange: () => {} },
      {
        case: "with a master password",
        device: DeviceType.WindowsDesktop,
        arrange: () => hasMasterPassword(true),
      },
      {
        case: "with biometric unlock off",
        device: DeviceType.WindowsDesktop,
        arrange: () => vaultTimeoutSettingsService.isBiometricLockSet.mockResolvedValue(false),
      },
      {
        case: "when biometrics aren't supported",
        device: DeviceType.WindowsDesktop,
        arrange: () => biometricsService.canEnableBiometricUnlock.mockResolvedValue(false),
      },
      {
        case: "when already enrolled",
        device: DeviceType.WindowsDesktop,
        arrange: () => biometricsService.hasPersistentKey.mockResolvedValue(true),
      },
    ])("changes nothing $case", async ({ device, arrange }) => {
      onDevice(device);
      arrange();

      await expect(sut.allowUnlockAfterRestartWithoutPin(userId)).resolves.toBeUndefined();

      expect(biometricsService.enrollPersistent).not.toHaveBeenCalled();
    });
  });
});
