import { WebAuthnCredentialReviewStatusResponse } from "./webauthn-credential-review-status.response";

describe("WebAuthnCredentialReviewStatusResponse", () => {
  it("reads both review values", () => {
    const response = new WebAuthnCredentialReviewStatusResponse({
      LoginCredentialsNeedReview: true,
      TwoFactorCredentialsNeedReview: true,
    });

    expect(response.loginCredentialsNeedReview).toBe(true);
    expect(response.twoFactorCredentialsNeedReview).toBe(true);
  });

  it.each([undefined, null, false, "true"])("reads %p as false", (value) => {
    const response = new WebAuthnCredentialReviewStatusResponse({
      LoginCredentialsNeedReview: value,
      TwoFactorCredentialsNeedReview: value,
    });

    expect(response.loginCredentialsNeedReview).toBe(false);
    expect(response.twoFactorCredentialsNeedReview).toBe(false);
  });
});
