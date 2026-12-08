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

/**
 * Whether a failed WebAuthn create call may come from an authenticator that supports none of the offered key
 * algorithms. Browsers report that case as `NotAllowedError`, which is also the error for a cancel or a timeout, so
 * the cause cannot be known. Some clients report it as `NotSupportedError`. Other errors, such as
 * `InvalidStateError` for an authenticator that is already registered, have a different cause.
 */
export function mayBeUnsupportedKeyAlgorithmError(error: unknown): boolean {
  const name = (error as { name?: unknown } | null | undefined)?.name;
  return name === "NotAllowedError" || name === "NotSupportedError";
}
