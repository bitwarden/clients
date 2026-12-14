import { Observable } from "rxjs";

import { UserId } from "../../../types/guid";

export abstract class DeviceTrustServiceAbstraction {
  /**
   * @deprecated - use supportsDeviceTrustByUserId instead as active user state is being deprecated
   * by Platform
   * @description Checks if the device trust feature is supported for the active user.
   */
  abstract supportsDeviceTrust$: Observable<boolean>;

  /**
   * Emits when a device has been trusted. This emission is specifically for the purpose of notifying
   * the consuming component to display a toast informing the user the device has been trusted.
   */
  abstract deviceTrusted$: Observable<void>;

  /**
   * @description Checks if the device trust feature is supported for the given user.
   */
  abstract supportsDeviceTrustByUserId$(userId: UserId): Observable<boolean>;

  /**
   * Retrieves the user's choice to trust the device on the next unlock, or `null` if none is
   * pending.
   */
  abstract getShouldTrustDevice(userId: UserId): Promise<boolean | null>;
  /** Records whether to trust the device on the next unlock. */
  abstract setShouldTrustDevice(userId: UserId, value: boolean): Promise<void>;

  /**
   * Notifies the server that the device has a device key, but didn't receive any associated decryption keys.
   * Note: For debugging purposes only.
   */
  abstract recordDeviceTrustLoss(userId: UserId): Promise<void>;
}
