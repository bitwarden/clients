import { UserId } from "@bitwarden/common/types/guid";

/**
 * Prompts the user to replace passkeys that need review. The default implementation prompts on
 * its own when the user lands on a vault page after login or unlock.
 */
export abstract class PasskeyReviewPromptService {
  /**
   * Shows the passkey review prompt if the user has passkeys that need review and has not asked
   * to be reminded later.
   *
   * @param userId The user to prompt.
   */
  abstract promptIfNeeded(userId: UserId): Promise<void>;
}
