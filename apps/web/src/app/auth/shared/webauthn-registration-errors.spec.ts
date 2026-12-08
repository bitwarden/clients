import { ErrorResponse } from "@bitwarden/common/models/response/error.response";

import {
  isNoRegistrationAlgorithmError,
  NoRegistrationAlgorithmErrorKey,
} from "./webauthn-registration-errors";

const errorBody = (key: string) => ({
  Message: "The model state is invalid.",
  ValidationErrors: { [key]: ["Any text"] },
});

describe("isNoRegistrationAlgorithmError", () => {
  it("returns true for a 400 with the server's validation error key", () => {
    const error = new ErrorResponse(errorBody(NoRegistrationAlgorithmErrorKey), 400);

    expect(isNoRegistrationAlgorithmError(error)).toBe(true);
  });

  it("uses the exact key that the server sends", () => {
    expect(NoRegistrationAlgorithmErrorKey).toBe("RegistrationAlgorithms");
  });

  it("returns false for a 400 with another validation error key", () => {
    const error = new ErrorResponse(errorBody("MasterPasswordHash"), 400);

    expect(isNoRegistrationAlgorithmError(error)).toBe(false);
  });

  it("returns false for a 400 without validation errors", () => {
    const error = new ErrorResponse({ Message: "User verification failed." }, 400);

    expect(isNoRegistrationAlgorithmError(error)).toBe(false);
  });

  it("returns false for another status code with the same key", () => {
    const error = new ErrorResponse(errorBody(NoRegistrationAlgorithmErrorKey), 500);

    expect(isNoRegistrationAlgorithmError(error)).toBe(false);
  });

  it("returns false for an error that is not an ErrorResponse", () => {
    expect(isNoRegistrationAlgorithmError(new Error(NoRegistrationAlgorithmErrorKey))).toBe(false);
  });
});
