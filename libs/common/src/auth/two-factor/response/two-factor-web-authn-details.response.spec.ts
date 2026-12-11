import { WebAuthnKeyResponse } from "./two-factor-web-authn-details.response";

describe("WebAuthnKeyResponse", () => {
  it("reads needsReview", () => {
    const response = new WebAuthnKeyResponse({ NeedsReview: true });

    expect(response.needsReview).toBe(true);
  });

  it.each([false, null, undefined, "true"])("reads %p as needsReview false", (needsReview) => {
    const response = new WebAuthnKeyResponse({ NeedsReview: needsReview });

    expect(response.needsReview).toBe(false);
  });
});
