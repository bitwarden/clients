import { Subscription } from "rxjs";

/**
 * Keeps the server-side culture of the active account (used to send emails in the user's language)
 * in sync with the client's locale: the language the user selected, or the browser/OS language
 * when the user has not picked one.
 */
export abstract class ServerCultureSyncService {
  /**
   * Starts syncing. Sends the locale once per user after unlock and again whenever it changes.
   * @returns the subscription, so callers can stop syncing.
   */
  abstract startSync(): Subscription;
}
