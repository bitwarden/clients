import { CoseAlgorithm } from "@bitwarden/common/auth/enums/cose-algorithm";

import { WebauthnLoginCredentialResponse } from "./webauthn-login-credential.response";

describe("WebauthnLoginCredentialResponse", () => {
  it.each(Object.values(CoseAlgorithm))("reads known algorithm %i", (algorithm) => {
    const response = new WebauthnLoginCredentialResponse({ Algorithm: algorithm });

    expect(response.algorithm).toBe(algorithm);
  });

  it.each([null, undefined, 3, "-7"])("reads %p as null", (algorithm) => {
    const response = new WebauthnLoginCredentialResponse({ Algorithm: algorithm });

    expect(response.algorithm).toBeNull();
  });
});
