import { WebAuthnCredentialReviewStatusResponse } from "./webauthn-credential-review-status.response";

export abstract class PasskeyReviewApiService {
  /**
   * Gets whether the active user's login passkeys and 2FA passkeys need review.
   *
   * @throws When the request fails, for example on a server that does not have the endpoint.
   */
  abstract getReviewStatus(): Promise<WebAuthnCredentialReviewStatusResponse>;
}
