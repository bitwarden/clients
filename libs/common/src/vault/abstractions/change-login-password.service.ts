import { CipherView } from "../models/view/cipher.view";

export abstract class ChangeLoginPasswordService {
  /**
   * Attempts to find a well-known change password URL for the given cipher. Only works for Login ciphers with at
   * least one http/https URL. If no well-known change password URL is found, the first URL is returned.
   * Checks each URL until the first reliable one well-known URL is found, otherwise returns the first URL.
   *
   * Non-Login ciphers and Logins with no valid http/https URLs return null.
   */
  abstract getChangePasswordUrl(cipher: CipherView): Promise<string | null>;

  /**
   * Whether {@link getChangePasswordUrl} has a URI it can act on for this cipher: a Login with
   * at least one http/https URL. Synchronous so callers can hide a "Change password" action
   * that would otherwise silently do nothing — e.g. for a login whose only URI is a `WIFI:`
   * QR-code payload rather than a website.
   */
  abstract canChangePassword(cipher: CipherView): boolean;
}
