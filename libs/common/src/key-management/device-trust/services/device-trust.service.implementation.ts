import { concatMap, firstValueFrom, map, Observable, switchMap } from "rxjs";

// This import has been flagged as unallowed for this class. It may be involved in a circular dependency loop.
// eslint-disable-next-line no-restricted-imports
import { UserDecryptionOptionsServiceAbstraction } from "@bitwarden/auth/common";
import { DeviceTrustClient } from "@bitwarden/sdk-internal";

import { AccountService } from "../../../auth/abstractions/account.service";
import { SdkService } from "../../../platform/abstractions/sdk/sdk.service";
import { UserId } from "../../../types/guid";
import { DeviceTrustServiceAbstraction } from "../abstractions/device-trust.service.abstraction";
import { DeviceKeyStorage } from "../device-key-storage";

export class DeviceTrustService implements DeviceTrustServiceAbstraction {
  supportsDeviceTrust$: Observable<boolean>;

  // The SDK stores the device key when it trusts the device. The emission triggers a toast in
  // consuming components.
  deviceTrusted$: Observable<void> = this.deviceKeyStorage.deviceKeyStored$.pipe(
    map((): void => undefined),
  );

  constructor(
    private deviceKeyStorage: DeviceKeyStorage,
    private userDecryptionOptionsService: UserDecryptionOptionsServiceAbstraction,
    private accountService: AccountService,
    private sdkService: SdkService,
  ) {
    this.supportsDeviceTrust$ = this.accountService.activeAccount$.pipe(
      switchMap((account) => {
        if (account == null) {
          return [false];
        }
        return this.userDecryptionOptionsService.userDecryptionOptionsById$(account.id).pipe(
          map((options) => {
            return options?.trustedDeviceOption != null;
          }),
        );
      }),
    );
  }

  supportsDeviceTrustByUserId$(userId: UserId): Observable<boolean> {
    return this.userDecryptionOptionsService.userDecryptionOptionsById$(userId).pipe(
      map((options) => {
        return options?.trustedDeviceOption != null;
      }),
    );
  }

  async getShouldTrustDevice(userId: UserId): Promise<boolean | null> {
    const choice = await this.withDeviceTrust(userId, (deviceTrust) => deviceTrust.trust_choice());
    return choice == null ? null : choice === "Trust";
  }

  async setShouldTrustDevice(userId: UserId, value: boolean): Promise<void> {
    await this.withDeviceTrust(userId, (deviceTrust) =>
      deviceTrust.set_trust_choice(value ? "Trust" : "DontTrust"),
    );
  }

  async recordDeviceTrustLoss(userId: UserId): Promise<void> {
    await this.withDeviceTrust(userId, (deviceTrust) => deviceTrust.record_trust_loss());
  }

  private async withDeviceTrust<T>(
    userId: UserId,
    fn: (deviceTrust: DeviceTrustClient) => Promise<T>,
  ): Promise<T> {
    return await firstValueFrom(
      this.sdkService.userClient$(userId).pipe(
        concatMap(async (sdk) => {
          using ref = sdk.take();
          return await fn(ref.value.user_crypto_management().device_trust());
        }),
      ),
    );
  }
}
