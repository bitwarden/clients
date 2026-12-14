import { firstValueFrom, Observable, Subject } from "rxjs";

// eslint-disable-next-line no-restricted-imports
import { SymmetricCryptoKey } from "@bitwarden/legacy-crypto";

import { PlatformUtilsService } from "../../platform/abstractions/platform-utils.service";
import { AbstractStorageService } from "../../platform/abstractions/storage.service";
import { StorageLocation } from "../../platform/enums";
import { StorageOptions } from "../../platform/models/domain/storage-options";
import { DEVICE_TRUST_DISK_LOCAL, StateProvider, UserKeyDefinition } from "../../platform/state";
import { UserId } from "../../types/guid";
import { DeviceKey } from "../../types/key";

/** Uses disk storage so that the device key can persist after log out and tab removal. */
export const DEVICE_KEY = new UserKeyDefinition<DeviceKey | null>(
  DEVICE_TRUST_DISK_LOCAL,
  "deviceKey",
  {
    deserializer: (deviceKey) =>
      deviceKey ? (SymmetricCryptoKey.fromJSON(deviceKey) as DeviceKey) : null,
    clearOn: [], // Device key is needed to log back into device, so we can't clear it automatically during lock or logout
    cleanupDelayMs: 0,
    debug: {
      enableRetrievalLogging: true,
      enableUpdateLogging: true,
    },
  },
);

const SECURE_STORAGE_KEY_SUFFIX = "_deviceKey";

/**
 * Persists the device key: in secure storage (the OS keychain on desktop) where the platform
 * supports it, otherwise in {@link DEVICE_KEY} state.
 */
export class DeviceKeyStorage {
  private readonly secureStorageSupported = this.platformUtilsService.supportsSecureStorage();
  private readonly deviceKeyStoredSubject = new Subject<UserId>();

  /** Emits the user id whenever a device key is stored for that user. */
  readonly deviceKeyStored$: Observable<UserId> = this.deviceKeyStoredSubject.asObservable();

  constructor(
    private platformUtilsService: PlatformUtilsService,
    private secureStorageService: AbstractStorageService,
    private stateProvider: StateProvider,
  ) {}

  async get(userId: UserId): Promise<DeviceKey | null> {
    if (!this.secureStorageSupported) {
      return await firstValueFrom(this.stateProvider.getUserState$(DEVICE_KEY, userId));
    }

    const deviceKey = await this.secureStorageService.get<ReturnType<SymmetricCryptoKey["toJSON"]>>(
      this.secureStorageKey(userId),
      this.secureStorageOptions(userId),
    );
    return deviceKey == null ? null : (SymmetricCryptoKey.fromJSON(deviceKey) as DeviceKey);
  }

  async set(userId: UserId, deviceKey: DeviceKey): Promise<void> {
    await this.write(userId, deviceKey);
    this.deviceKeyStoredSubject.next(userId);
  }

  async clear(userId: UserId): Promise<void> {
    if (!this.secureStorageSupported) {
      await this.stateProvider.setUserState(DEVICE_KEY, null, userId);
      return;
    }

    await this.secureStorageService.remove(
      this.secureStorageKey(userId),
      this.secureStorageOptions(userId),
    );
  }

  private async write(userId: UserId, deviceKey: DeviceKey): Promise<void> {
    if (!this.secureStorageSupported) {
      await this.stateProvider.setUserState(DEVICE_KEY, deviceKey.toJSON() as DeviceKey, userId);
      return;
    }

    await this.secureStorageService.save(
      this.secureStorageKey(userId),
      deviceKey,
      this.secureStorageOptions(userId),
    );
  }

  private secureStorageKey(userId: UserId): string {
    return `${userId}${SECURE_STORAGE_KEY_SUFFIX}`;
  }

  private secureStorageOptions(userId: UserId): StorageOptions {
    return {
      storageLocation: StorageLocation.Disk,
      useSecureStorage: true,
      userId: userId,
    };
  }
}
