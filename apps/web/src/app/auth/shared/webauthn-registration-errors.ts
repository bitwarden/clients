import { ErrorResponse } from "@bitwarden/common/models/response/error.response";

/**
 * The server's error message when it accepts no key algorithm for a new WebAuthn credential. The server keeps this
 * text stable so that clients can match it.
 */
export const NoRegistrationAlgorithmMessage =
  "No key algorithm is available for a new WebAuthn credential.";

/**
 * Whether the error is the server refusing to start a WebAuthn registration because it accepts no key algorithm.
 */
export function isNoRegistrationAlgorithmError(error: unknown): boolean {
  return (
    error instanceof ErrorResponse &&
    error.statusCode === 400 &&
    error.message === NoRegistrationAlgorithmMessage
  );
}
