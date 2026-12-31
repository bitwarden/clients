/** Why a passkey support check failed, so the copy can say what to do about it. */
export type PasskeyFailureKind = "offline" | "directory" | "unknown";

/** A failed passkey check as the views show it. */
export type PasskeyFailure = {
  kind: PasskeyFailureKind;
  /** The user pressed "Try again" and the check failed again. */
  retried: boolean;
};

/** Localization keys for a failure's title and body. */
export type PasskeyFailureCopy = { titleKey: string; descriptionKey: string };

/** HTTP statuses that mean the directory could not answer right now. */
const DIRECTORY_UNAVAILABLE_STATUSES = new Set([404, 408, 429, 500, 502, 503, 504]);

/**
 * Sorts a failure by cause. Without the underlying error, only being offline can be told
 * apart; anything else is unknown.
 */
export function classifyPasskeyFailure(
  error?: unknown,
  online: boolean = typeof navigator === "undefined" || navigator.onLine,
): PasskeyFailureKind {
  if (!online) {
    return "offline";
  }
  if (error == null || typeof error !== "object") {
    return "unknown";
  }
  const { name, statusCode, status } = error as {
    name?: unknown;
    statusCode?: unknown;
    status?: unknown;
  };
  if (name === "TimeoutError" || name === "AbortError") {
    return "directory";
  }
  const code = typeof statusCode === "number" ? statusCode : status;
  if (typeof code === "number" && DIRECTORY_UNAVAILABLE_STATUSES.has(code)) {
    return "directory";
  }
  // fetch rejects with a bare TypeError when the request never got an answer.
  if (error instanceof TypeError) {
    return "directory";
  }
  return "unknown";
}

/** The title and body to show for a failure; no failure details reads as unknown. */
export function passkeyFailureCopy(failure?: PasskeyFailure | null): PasskeyFailureCopy {
  if (failure?.retried) {
    return {
      titleKey: "passkeyOpportunitiesStillFailed",
      descriptionKey: "passkeyOpportunitiesStillFailedDesc",
    };
  }
  switch (failure?.kind) {
    case "offline":
      return {
        titleKey: "passkeyOpportunitiesFailed",
        descriptionKey: "passkeyOpportunitiesFailedOfflineDesc",
      };
    case "directory":
      return {
        titleKey: "passkeyOpportunitiesFailed",
        descriptionKey: "passkeyOpportunitiesFailedDirectoryDesc",
      };
    default:
      return {
        titleKey: "passkeyOpportunitiesFailed",
        descriptionKey: "passkeyOpportunitiesFailedDesc",
      };
  }
}
