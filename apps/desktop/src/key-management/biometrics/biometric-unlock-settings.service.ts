import { firstValueFrom } from "rxjs";

import { UserDecryptionOptionsServiceAbstraction } from "@bitwarden/auth/common";
import { DeviceType } from "@bitwarden/common/enums";
import { PinServiceAbstraction } from "@bitwarden/common/key-management/pin/pin.service.abstraction";
import { VaultTimeoutSettingsService } from "@bitwarden/common/key-management/vault-timeout";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { UserId } from "@bitwarden/common/types/guid";
import { UserKey } from "@bitwarden/common/types/key";
import { BiometricStateService, BiometricsStatus, KeyService } from "@bitwarden/key-management";
import { AutoUnlockService } from "@bitwarden/unlock";

import { DesktopBiometricsService } from "./desktop.biometrics.service";

/** The stored biometric unlock settings. */
export interface BiometricUnlockSettings {
  readonly biometric: boolean;
  readonly requireMasterPasswordOnAppRestart: boolean;
  readonly autoPromptBiometrics: boolean;
}

/**
 * Reads and changes biometric unlock and its restart option for the desktop settings. Runs in
 * the renderer, which holds the unlocked user key.
 *
 * A change can fail part way, e.g. when the user cancels the system prompt to enroll for unlock
 * after a restart. It then throws, and `getSettings` returns what was stored.
 */
export class BiometricUnlockSettingsService {
  constructor(
    private keyService: KeyService,
    private biometricsService: DesktopBiometricsService,
    private biometricStateService: BiometricStateService,
    private autoUnlockService: AutoUnlockService,
    private vaultTimeoutSettingsService: VaultTimeoutSettingsService,
    private pinService: PinServiceAbstraction,
    private userDecryptionOptionsService: UserDecryptionOptionsServiceAbstraction,
    private platformUtilsService: PlatformUtilsService,
  ) {}

  async getSettings(userId: UserId): Promise<BiometricUnlockSettings> {
    const [biometric, hasPersistentKey, autoPromptBiometrics] = await Promise.all([
      this.vaultTimeoutSettingsService.isBiometricLockSet(userId),
      this.biometricsService.hasPersistentKey(userId),
      firstValueFrom(this.biometricStateService.promptAutomatically$(userId)),
    ]);
    return {
      biometric,
      requireMasterPasswordOnAppRestart: !hasPersistentKey,
      autoPromptBiometrics,
    };
  }

  /** Sets biometrics up when the system can do it without the user. */
  async setUpIfNeeded(): Promise<"ready" | "manualSetupNeeded"> {
    const status = await this.biometricsService.getBiometricsStatus();
    if (status === BiometricsStatus.ManualSetupNeeded) {
      return "manualSetupNeeded";
    }
    if (status === BiometricsStatus.AutoSetupNeeded) {
      await this.biometricsService.setupBiometrics();
    }
    return "ready";
  }

  /**
   * Turns biometric unlock on. On Windows and Linux, biometrics only unlock after a restart when
   * the user has neither a master password nor a PIN.
   * @throws If storing the key fails, which leaves biometric unlock off, or if a later step fails
   */
  async enable(userId: UserId): Promise<void> {
    if (!(await this.biometricsService.canEnableBiometricUnlock())) {
      await this.disable(userId);
      return;
    }

    try {
      await this.biometricStateService.setBiometricUnlockEnabled(true, userId);
      await this.storeKey(userId);
    } catch (error) {
      await this.biometricStateService.setBiometricUnlockEnabled(false, userId);
      throw error;
    }

    // The key is stored, so biometrics unlock even if setting up unlock after a restart fails.
    try {
      await this.applyRestartDefaults(userId);
    } finally {
      await this.autoUnlockService.refreshAutoUnlockKey(userId);
      await this.disableUnlessAvailable(userId);
    }
  }

  async disable(userId: UserId): Promise<void> {
    await this.biometricStateService.setBiometricUnlockEnabled(false, userId);
    await this.biometricsService.deleteBiometricUnlockKeyForUser(userId);
    await this.autoUnlockService.refreshAutoUnlockKey(userId);
  }

  /** Requiring it also turns off the automatic prompt, whose setting is then hidden. */
  async setRequireMasterPasswordOnAppRestart(userId: UserId, required: boolean): Promise<void> {
    if (required) {
      await this.biometricStateService.setPromptAutomatically(false, userId);
      await this.removePersistent(userId);
    } else {
      await this.enrollPersistentIfNeeded(userId);
    }
  }

  async setAutoPrompt(userId: UserId, enabled: boolean): Promise<void> {
    await this.biometricStateService.setPromptAutomatically(enabled, userId);
  }

  /**
   * Call before removing the PIN. Without a master password, the PIN may be the only way to
   * unlock after a restart, so on Windows and Linux biometrics take that over.
   * @throws If biometrics can't take over; keep the PIN then
   */
  async allowUnlockAfterRestartWithoutPin(userId: UserId): Promise<void> {
    if (!this.isWindowsOrLinux()) {
      return;
    }
    const [hasMasterPassword, biometric, supported] = await Promise.all([
      this.hasMasterPassword(userId),
      this.vaultTimeoutSettingsService.isBiometricLockSet(userId),
      this.biometricsService.canEnableBiometricUnlock(),
    ]);
    if (!hasMasterPassword && biometric && supported) {
      await this.enrollPersistentIfNeeded(userId);
    }
  }

  /** Decides whether biometrics unlock after a restart, for newly enabled biometric unlock. */
  private async applyRestartDefaults(userId: UserId): Promise<void> {
    if (this.isWindowsOrLinux()) {
      // Recommended settings for Windows Hello and Linux system authentication
      await this.biometricStateService.setPromptAutomatically(false, userId);
      const [hasMasterPassword, hasPin] = await Promise.all([
        this.hasMasterPassword(userId),
        this.pinService.isPinSet(userId),
      ]);
      await this.setRequireMasterPasswordOnAppRestart(userId, hasMasterPassword || hasPin);
    } else if (this.platformUtilsService.getDevice() === DeviceType.MacOsDesktop) {
      // Touch ID always persists the key. Enrolling records the enrolled key id, so the
      // re-enrollment migration detects a key rotation.
      await this.enrollPersistent(userId);
    }
  }

  private async disableUnlessAvailable(userId: UserId): Promise<void> {
    const status = await this.biometricsService.getBiometricsStatusForUser(userId);
    if (status !== BiometricsStatus.Available) {
      await this.biometricStateService.setBiometricUnlockEnabled(false, userId);
    }
  }

  private async enrollPersistentIfNeeded(userId: UserId): Promise<void> {
    if (!(await this.biometricsService.hasPersistentKey(userId))) {
      await this.enrollPersistent(userId);
    }
  }

  private async enrollPersistent(userId: UserId): Promise<void> {
    const userKey = await this.getUserKey(userId);
    await this.biometricsService.enrollPersistent(userId, userKey);
  }

  private async storeKey(userId: UserId): Promise<void> {
    const userKey = await this.getUserKey(userId);
    await this.biometricsService.setBiometricProtectedUnlockKeyForUser(userId, userKey);
  }

  private async removePersistent(userId: UserId): Promise<void> {
    const userKey = await this.getUserKey(userId);
    await this.biometricsService.deleteBiometricUnlockKeyForUser(userId);
    await this.biometricsService.setBiometricProtectedUnlockKeyForUser(userId, userKey);
  }

  private async getUserKey(userId: UserId): Promise<UserKey> {
    const userKey = await firstValueFrom(this.keyService.userKey$(userId));
    if (userKey == null) {
      throw new Error("User key is not available");
    }
    return userKey;
  }

  private async hasMasterPassword(userId: UserId): Promise<boolean> {
    return await firstValueFrom(this.userDecryptionOptionsService.hasMasterPasswordById$(userId));
  }

  private isWindowsOrLinux(): boolean {
    const device = this.platformUtilsService.getDevice();
    return device === DeviceType.WindowsDesktop || device === DeviceType.LinuxDesktop;
  }
}
