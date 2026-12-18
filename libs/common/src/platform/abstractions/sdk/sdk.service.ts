import { Observable } from "rxjs";

import {
  InitUserCryptoRequest,
  PasswordManagerClient,
  Uuid,
  DeviceType as SdkDeviceType,
  UnsignedSharedKey,
} from "@bitwarden/sdk-internal";

import { DeviceType } from "../../../enums";
import { OrganizationId, UserId } from "../../../types/guid";
import { Rc } from "../../misc/reference-counting/rc";
import { Utils } from "../../misc/utils";

export class UserNotLoggedInError extends Error {
  constructor(userId: UserId) {
    super(`User (${userId}) is not logged in`);
  }
}

/**
 * Why the user's long-lived SDK client cannot take a push right now.
 *
 * - `locked`: the client holds no user key, or is still being created and will start locked.
 * - `missing`: the user has no client, because the user logged out, the client was never created,
 *   or its creation failed.
 */
export type SdkClientUnavailableReason = "locked" | "missing";

/**
 * The user's long-lived SDK client cannot take a push right now. Only thrown on the long-lived
 * path. A caller that keeps the pushed data in state can catch it, because the client loads that
 * state when it is created or unlocked.
 */
export class SdkClientUnavailableError extends Error {
  constructor(
    readonly userId: UserId,
    readonly reason: SdkClientUnavailableReason,
    readonly cause?: unknown,
  ) {
    super(`The SDK client of user (${userId}) is unavailable: ${reason}`);
    this.name = "SdkClientUnavailableError";
  }
}

export class InvalidUuid extends Error {
  constructor(uuid: string) {
    super(`Invalid UUID: ${uuid}`);
  }
}

export function toSdkDevice(device: DeviceType): SdkDeviceType {
  switch (device) {
    case DeviceType.Android:
      return "Android";
    case DeviceType.iOS:
      return "iOS";
    case DeviceType.ChromeExtension:
      return "ChromeExtension";
    case DeviceType.FirefoxExtension:
      return "FirefoxExtension";
    case DeviceType.OperaExtension:
      return "OperaExtension";
    case DeviceType.EdgeExtension:
      return "EdgeExtension";
    case DeviceType.WindowsDesktop:
      return "WindowsDesktop";
    case DeviceType.MacOsDesktop:
      return "MacOsDesktop";
    case DeviceType.LinuxDesktop:
      return "LinuxDesktop";
    case DeviceType.ChromeBrowser:
      return "ChromeBrowser";
    case DeviceType.FirefoxBrowser:
      return "FirefoxBrowser";
    case DeviceType.OperaBrowser:
      return "OperaBrowser";
    case DeviceType.EdgeBrowser:
      return "EdgeBrowser";
    case DeviceType.IEBrowser:
      return "IEBrowser";
    case DeviceType.UnknownBrowser:
      return "UnknownBrowser";
    case DeviceType.AndroidAmazon:
      return "AndroidAmazon";
    case DeviceType.UWP:
      return "UWP";
    case DeviceType.SafariBrowser:
      return "SafariBrowser";
    case DeviceType.VivaldiBrowser:
      return "VivaldiBrowser";
    case DeviceType.VivaldiExtension:
      return "VivaldiExtension";
    case DeviceType.SafariExtension:
      return "SafariExtension";
    case DeviceType.Server:
      return "Server";
    case DeviceType.WindowsCLI:
      return "WindowsCLI";
    case DeviceType.MacOsCLI:
      return "MacOsCLI";
    case DeviceType.LinuxCLI:
      return "LinuxCLI";
    default:
      return "SDK";
  }
}

/**
 * Converts a string to UUID. Will throw an error if the UUID is non valid.
 */
export function asUuid<T extends Uuid>(uuid: string): T {
  if (Utils.isGuid(uuid)) {
    return uuid as T;
  }

  throw new InvalidUuid(uuid);
}

/**
 * Converts a UUID to the string representation.
 */
export function uuidAsString<T extends Uuid>(uuid: T): string {
  return uuid as unknown as string;
}

/**
 * The data needed to unlock a user's SDK client.
 */
export type SdkUnlockRequest = Omit<InitUserCryptoRequest, "email" | "kdfParams" | "upgradeToken">;

export abstract class SdkService {
  /**
   * Retrieve the version of the SDK.
   */
  abstract version$: Observable<string>;

  /**
   * Retrieve a client initialized without a user.
   * This client can only be used for operations that don't require a user context.
   */
  abstract client$: Observable<PasswordManagerClient>;

  /**
   * Starts following the logged-in accounts, so each user on the long-lived path gets a client.
   * Call once at app startup, after state migrations and before any unlock. Until then, an
   * {@link unlock} or {@link userClient$} for a logged-in user waits. Calling it again does
   * nothing.
   */
  abstract init(): void;

  /**
   * Retrieve a client initialized for a specific user.
   * This client can be used for operations that require a user context, such as retrieving ciphers
   * and operations involving crypto. It can also be used for operations that don't require a user context.
   *
   *   - If the user is not logged when the subscription is created, the observable will complete
   *     immediately with {@link UserNotLoggedInError}.
   *   - If the user is logged in, the observable will emit the client and complete without an error
   *     when the user logs out. The returned client MAY be locked or unlocked depending on the state
   *     of the user.
   *
   * **WARNING:** Do not use `firstValueFrom(userClient$)`! Any operations on the client must be done within the observable.
   * The client will be destroyed when the observable is no longer subscribed to.
   * Please let platform know if you need a client that is not destroyed when the observable is no longer subscribed to.
   *
   * @param userId The user id for which to retrieve the client
   */
  abstract userClient$(userId: UserId): Observable<Rc<PasswordManagerClient>>;

  /**
   * Whether the user's client can decrypt: user crypto initialized **and** organization keys applied.
   * False from an {@link unlock} until {@link setOrgKeys} completes it, also when the client was
   * already unlocked or ready, and after {@link lock} or {@link logout}. Always true while the
   * long-lived client rollout is off.
   *
   * The user key appearing in state is not a readiness signal: it is written partway through
   * {@link unlock}, before {@link setOrgKeys} has run.
   * @param userId The user whose client to check
   */
  abstract cryptoReady$(userId: UserId): Observable<boolean>;

  /**
   * Unlock the user's long-lived client. The request is checked also when the client already
   * holds a user key: a wrong PIN or password rejects and leaves the client locked.
   *
   * Returns the unlocked client, or `null` on the short-lived path, where the caller unlocks
   * through the register client.
   *
   * @param userId The user whose client to unlock
   * @param request The data needed to unlock the client
   * @returns The unlocked client, or `null` to fall back to the register client
   */
  abstract unlock(
    userId: UserId,
    request: SdkUnlockRequest,
  ): Promise<Rc<PasswordManagerClient> | null>;

  /**
   * Clear the in-memory user key (lock).
   * @param userId The user whose client to lock
   */
  abstract lock(userId: UserId): Promise<void>;

  /**
   * Log the user out of the SDK. Once this resolves, the user's client holds none of the user's
   * keys. The client stays available to logout cleanup until the user's access token is removed,
   * which disposes it and completes its `userClient$`.
   * @param userId The user to log out
   */
  abstract logout(userId: UserId): Promise<void>;

  /**
   * Apply feature flags to the user's long-lived client. Waits for a client that is being
   * created. Does nothing on the short-lived path.
   * @param userId The user whose client to update
   * @param flags The feature flags to apply
   * @throws {SdkClientUnavailableError} with reason `missing` if the user has no client
   */
  abstract setFlags(userId: UserId, flags: Map<string, boolean>): Promise<void>;

  /**
   * Apply organization keys to the user's long-lived client. Does nothing on the short-lived
   * path.
   * @throws {SdkClientUnavailableError} with reason `locked` if the client is locked or being
   * created, and `missing` if the user has no client
   * @param userId The user whose client to update
   * @param orgKeys The organization keys, each encapsulated to the user's public key
   */
  abstract setOrgKeys(
    userId: UserId,
    orgKeys: Record<OrganizationId, UnsignedSharedKey>,
  ): Promise<void>;
}
