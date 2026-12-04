import { DesktopAutotypePairingUri } from "@bitwarden/common/desktop-native/models/desktop-autotype-pairing-uri";

/**
 * This service provides functions related to the Autotype Pairing Flow.
 *
 * This is currently only meant to be used from the Bitwarden desktop app. Other clients don't
 * provide it, so shared code must inject it as optional.
 */
export abstract class AppPairingService {
  /**
   * Lists the apps currently running, sorted by app name. Only Windows is supported; other
   * platforms return an empty array.
   *
   * Returns `null` if the request failed, timed out or was aborted through `signal`.
   *
   * The pairing URIs hold the apps' names and paths, so they must never be logged.
   */
  abstract getRunningApps(signal: AbortSignal): Promise<DesktopAutotypePairingUri[] | null>;
}
