import { ErrorResponse } from "@bitwarden/common/models/response/error.response";

import {
  isNoRegistrationAlgorithmError,
  NoRegistrationAlgorithmMessage,
} from "./webauthn-registration-errors";

describe("isNoRegistrationAlgorithmError", () => {
  it("returns true for a 400 with the server's message", () => {
    const error = new ErrorResponse({ Message: NoRegistrationAlgorithmMessage }, 400);

    expect(isNoRegistrationAlgorithmError(error)).toBe(true);
  });

  it("matches the exact text that the server sends", () => {
    expect(NoRegistrationAlgorithmMessage).toBe(
      "No key algorithm is available for a new WebAuthn credential.",
    );
  });

  it("returns false for a 400 with another message", () => {
    const error = new ErrorResponse({ Message: "User verification failed." }, 400);

    expect(isNoRegistrationAlgorithmError(error)).toBe(false);
  });

  it("returns false for another status code with the same message", () => {
    const error = new ErrorResponse({ Message: NoRegistrationAlgorithmMessage }, 500);

    expect(isNoRegistrationAlgorithmError(error)).toBe(false);
  });

  it("returns false for an error that is not an ErrorResponse", () => {
    expect(isNoRegistrationAlgorithmError(new Error(NoRegistrationAlgorithmMessage))).toBe(false);
  });
});
