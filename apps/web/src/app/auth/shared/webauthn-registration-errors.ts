import { ErrorResponse } from "@bitwarden/common/models/response/error.response";

/**
 * The validation error key that the server uses when it accepts no key algorithm for a new WebAuthn credential.
 * The server keeps this key stable so that clients can look for it.
 */
export const NoRegistrationAlgorithmErrorKey = "RegistrationAlgorithms";

/**
 * Whether the error is the server refusing to start a WebAuthn registration because it accepts no key algorithm.
 */
export function isNoRegistrationAlgorithmError(error: unknown): boolean {
  return (
    error instanceof ErrorResponse &&
    error.statusCode === 400 &&
    error.validationErrors?.[NoRegistrationAlgorithmErrorKey] != null
  );
}
