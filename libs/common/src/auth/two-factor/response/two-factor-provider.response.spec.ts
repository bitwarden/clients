import { TwoFactorProviderResponse } from "./two-factor-provider.response";

describe("TwoFactorProviderResponse", () => {
  it("reads webAuthnKeysNeedReview", () => {
    const response = new TwoFactorProviderResponse({ WebAuthnKeysNeedReview: true });

    expect(response.webAuthnKeysNeedReview).toBe(true);
  });

  it.each([false, null, undefined, "true"])(
    "reads %p as webAuthnKeysNeedReview false",
    (needReview) => {
      const response = new TwoFactorProviderResponse({ WebAuthnKeysNeedReview: needReview });

      expect(response.webAuthnKeysNeedReview).toBe(false);
    },
  );
});
