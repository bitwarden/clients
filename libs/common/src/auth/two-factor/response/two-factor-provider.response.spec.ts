import { CoseAlgorithm } from "../../enums/cose-algorithm";

import { TwoFactorProviderResponse } from "./two-factor-provider.response";

describe("TwoFactorProviderResponse", () => {
  it("reads the known WebAuthn key algorithms", () => {
    const response = new TwoFactorProviderResponse({
      WebAuthnKeyAlgorithms: [CoseAlgorithm.ES256, CoseAlgorithm.ES384],
    });

    expect(response.webAuthnKeyAlgorithms).toEqual([CoseAlgorithm.ES256, CoseAlgorithm.ES384]);
  });

  it("leaves out algorithms that are not known", () => {
    const response = new TwoFactorProviderResponse({
      WebAuthnKeyAlgorithms: [CoseAlgorithm.EdDSA, 3, "-7", null],
    });

    expect(response.webAuthnKeyAlgorithms).toEqual([CoseAlgorithm.EdDSA]);
  });

  it.each([null, undefined, "ES256"])("reads %p as no WebAuthn key algorithms", (algorithms) => {
    const response = new TwoFactorProviderResponse({ WebAuthnKeyAlgorithms: algorithms });

    expect(response.webAuthnKeyAlgorithms).toEqual([]);
  });
});
