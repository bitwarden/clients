import { CoseAlgorithm } from "../../enums/cose-algorithm";

import { WebAuthnKeyResponse } from "./two-factor-web-authn-details.response";

describe("WebAuthnKeyResponse", () => {
  it.each(Object.values(CoseAlgorithm))("reads known algorithm %i", (algorithm) => {
    const response = new WebAuthnKeyResponse({ Algorithm: algorithm });

    expect(response.algorithm).toBe(algorithm);
  });

  it.each([null, undefined, 3, "-7"])("reads %p as null", (algorithm) => {
    const response = new WebAuthnKeyResponse({ Algorithm: algorithm });

    expect(response.algorithm).toBeNull();
  });
});
