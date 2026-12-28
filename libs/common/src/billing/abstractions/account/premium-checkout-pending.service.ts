import { UserId } from "../../../types/guid";

/** Context recorded when external checkout launches */
export type PremiumCheckoutPending = {
  featureNameKey?: string;
  /** Set once the user has closed the processing dialog without Premium having arrived. */
  acknowledged?: boolean;
};

/**
 * Tracks whether the active user was sent to an external Stripe checkout flow
 * (browser tab / desktop default browser window) so the client can recover the
 * one-time `PremiumStatusChanged` push by syncing when it regains focus.
 *
 * The record lasts until the checkout return has finished, which includes the
 * time its processing dialog is open. Upgrade nudges stay closed while a record
 * with a feature name exists.
 *
 * Closing the processing dialog before Premium arrives acknowledges the record
 * instead of clearing it. Later returns then keep checking for Premium without
 * reopening the dialog, and upgrade nudges can open again, since the user may
 * have left checkout without paying.
 *
 * State is memory-scoped: it clears on app restart and on logout.
 */
export abstract class PremiumCheckoutPendingService {
  /** Records that the user was sent to external checkout, with optional feature context. */
  abstract markCheckoutLaunched(userId: UserId, context?: PremiumCheckoutPending): Promise<void>;

  /** Reads the pending checkout record without clearing it; `null` when none is pending. */
  abstract getCheckoutPending(userId: UserId): Promise<PremiumCheckoutPending | null>;

  /** Marks the pending checkout as acknowledged by the user. Does nothing when none is pending. */
  abstract acknowledgeCheckoutPending(userId: UserId): Promise<void>;

  /** Clears any pending checkout. */
  abstract clearCheckoutPending(userId: UserId): Promise<void>;
}
