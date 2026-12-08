import { WebauthnLoginCredentialCreateOptionsResponse } from "./webauthn-login-credential-create-options.response";

// The response converts some option values in place, so each test needs its own object.
const makeOptions = () => ({
  challenge: "AQID",
  excludeCredentials: [] as unknown[],
  pubKeyCredParams: [{ type: "public-key", alg: -7 }],
  rp: { id: "example.com", name: "Example" },
  user: { id: "AQID", name: "user", displayName: "User" },
});

describe("WebauthnLoginCredentialCreateOptionsResponse", () => {
  it.each([true, false])("reads hasExcludedAlgorithms %s", (hasExcludedAlgorithms) => {
    const response = new WebauthnLoginCredentialCreateOptionsResponse({
      options: makeOptions(),
      token: "token",
      hasExcludedAlgorithms,
    });

    expect(response.hasExcludedAlgorithms).toBe(hasExcludedAlgorithms);
  });

  it("defaults hasExcludedAlgorithms to false when the server does not send it", () => {
    const response = new WebauthnLoginCredentialCreateOptionsResponse({
      options: makeOptions(),
      token: "token",
    });

    expect(response.hasExcludedAlgorithms).toBe(false);
  });
});
