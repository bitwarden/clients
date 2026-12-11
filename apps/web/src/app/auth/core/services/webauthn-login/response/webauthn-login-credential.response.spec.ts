import { WebauthnLoginCredentialResponse } from "./webauthn-login-credential.response";

describe("WebauthnLoginCredentialResponse", () => {
  it("reads needsReview", () => {
    const response = new WebauthnLoginCredentialResponse({ NeedsReview: true });

    expect(response.needsReview).toBe(true);
  });

  it.each([false, null, undefined, "true"])("reads %p as needsReview false", (needsReview) => {
    const response = new WebauthnLoginCredentialResponse({ NeedsReview: needsReview });

    expect(response.needsReview).toBe(false);
  });
});
