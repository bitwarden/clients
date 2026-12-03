/**
 * An error that keeps technical detail in `message` for logs and carries i18n keys for the copy
 * shown to users. Display boundaries (ValidationService, login, CLI) translate the keys instead of
 * showing `message`.
 */
export class UserFacingError extends Error {
  readonly cause?: unknown;
  /** When absent, the display boundary picks a title for its context. */
  readonly userTitleKey?: string;

  constructor(
    message: string,
    readonly userMessageKey: string,
    options?: { cause?: unknown; userTitleKey?: string },
  ) {
    super(message);
    this.name = new.target.name;
    this.cause = options?.cause;
    this.userTitleKey = options?.userTitleKey;
  }
}

/** The server (or something in front of it, like a CDN) sent a body that doesn't match the API contract. */
export class UnexpectedServerResponseError extends UserFacingError {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, "unexpectedServerResponse", options);
  }
}

/** The server response is missing data that newer clients require, usually from version skew. */
export class IncompleteServerResponseError extends UserFacingError {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, "incompleteServerResponseUpdateServer", options);
  }
}

/** Prelogin KDF settings fell below the minimums, so the login was stopped before deriving keys. */
export class PreloginSecurityCheckError extends UserFacingError {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, "loginStoppedToProtectAccount", options);
  }
}

/** The request never reached the server (offline, DNS, blocked by a proxy or CORS failure). */
export class NetworkError extends UserFacingError {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, "cannotConnectToBitwardenDesc", {
      ...options,
      userTitleKey: "cannotConnectToBitwarden",
    });
  }
}

/** The server or an edge rule rate limited the request (HTTP 429). */
export class TooManyRequestsError extends UserFacingError {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, "tooManyAttemptsDesc", { ...options, userTitleKey: "tooManyAttemptsTitle" });
  }
}

export function errorMessageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
