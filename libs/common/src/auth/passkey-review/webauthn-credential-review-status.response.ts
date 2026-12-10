import { BaseResponse } from "../../models/response/base.response";

/**
 * Whether the user has login passkeys or 2FA passkeys that use an algorithm the server marks for
 * review. The passkeys still work for login.
 */
export class WebAuthnCredentialReviewStatusResponse extends BaseResponse {
  /** Whether one or more of the user's login passkeys need review. */
  loginCredentialsNeedReview: boolean;
  /** Whether one or more of the user's 2FA passkeys need review. */
  twoFactorCredentialsNeedReview: boolean;

  constructor(response: unknown) {
    super(response);
    this.loginCredentialsNeedReview =
      this.getResponseProperty("LoginCredentialsNeedReview") === true;
    this.twoFactorCredentialsNeedReview =
      this.getResponseProperty("TwoFactorCredentialsNeedReview") === true;
  }
}
