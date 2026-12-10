import { PasskeyReviewTarget } from "@bitwarden/common/auth/passkey-review";

export abstract class PasskeyReviewNavigationService {
  /**
   * Opens the web vault page where the user manages the given kind of passkey.
   *
   * @param target The kind of passkey to review.
   */
  abstract openManagementPage(target: PasskeyReviewTarget): Promise<void>;
}
