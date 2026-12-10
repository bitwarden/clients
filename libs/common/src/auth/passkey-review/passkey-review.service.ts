import { UserId } from "../../types/guid";

import { PasskeyReviewTarget } from "./passkey-review-target";

export abstract class PasskeyReviewService {
  /**
   * Gets the kind of passkey that the user should review now, so a prompt can send the user to its
   * management page. Login passkeys come first when both kinds need review.
   *
   * Asks the server at most once until the user locks or logs out. Returns `null` without a
   * server call while a reminder set by {@link remindLater} is active, or after an earlier check
   * in the same session.
   *
   * @param userId The user to check.
   * @returns The kind of passkey to review, or `null` when the user should not be prompted.
   */
  abstract getReviewTarget(userId: UserId): Promise<PasskeyReviewTarget | null>;

  /**
   * Stops {@link getReviewTarget} from prompting the user on this client for 7 days.
   *
   * @param userId The user who asked to be reminded later.
   */
  abstract remindLater(userId: UserId): Promise<void>;
}
