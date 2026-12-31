import { SecretExpirationStatus } from "@bitwarden/bit-sm";
import { Response } from "@bitwarden/cli/models/response";

/** How `bw sm` prints the expiration status the server works out for a secret. */
export type SmSecretExpirationStatus = "active" | "expiringSoon" | "expired";

const STATUS_NAMES: Record<SecretExpirationStatus, SmSecretExpirationStatus> = {
  [SecretExpirationStatus.Active]: "active",
  [SecretExpirationStatus.ExpiringSoon]: "expiringSoon",
  [SecretExpirationStatus.Expired]: "expired",
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/i;
const HAS_OFFSET = /(Z|[+-]\d{2}:?\d{2})$/i;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function smSecretExpirationStatus(
  status: SecretExpirationStatus | null | undefined,
): SmSecretExpirationStatus | null {
  return status == null ? null : (STATUS_NAMES[status] ?? null);
}

/**
 * Parses an ISO 8601 date or date and time. A value with no offset is read as UTC, which is
 * how the server stores and returns expiration dates.
 * @returns the time in milliseconds, or undefined when the value is not a valid date.
 */
export function parseSmExpirationDate(value: string): number | undefined {
  const trimmed = value.trim();
  if (!ISO_DATE.test(trimmed)) {
    return undefined;
  }
  const isDateOnly = !trimmed.toUpperCase().includes("T");
  const time = Date.parse(isDateOnly || HAS_OFFSET.test(trimmed) ? trimmed : trimmed + "Z");
  return Number.isNaN(time) ? undefined : time;
}

/**
 * Reads the `expiresAt` property of a secret request.
 * @returns undefined when the property is absent, null when it asks for the date to be removed,
 * otherwise the date as a UTC ISO string.
 */
export function readSmSecretExpiresAt(
  request: Record<string, unknown>,
): { expiresAt?: string | null; error?: undefined } | { expiresAt?: undefined; error: Response } {
  const value = request.expiresAt;
  if (value === undefined) {
    return {};
  }
  if (value === null) {
    return { expiresAt: null };
  }
  const time = typeof value === "string" ? parseSmExpirationDate(value) : undefined;
  if (time === undefined) {
    return {
      error: Response.badRequest(
        "`expiresAt` must be an ISO 8601 date such as `2027-01-31` or " +
          "`2027-01-31T17:00:00Z`, or null to remove the expiration date.",
      ),
    };
  }
  return { expiresAt: new Date(time).toISOString() };
}

/** Whether two expiration dates are the same moment. Two missing dates are the same. */
export function isSameSmExpiration(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  const timeA = a == null ? undefined : parseSmExpirationDate(a);
  const timeB = b == null ? undefined : parseSmExpirationDate(b);
  return timeA === timeB;
}

/** The `bw sm secret list` expiration filters, as typed on the command line or sent to serve. */
export type SmSecretExpirationFilterInput = {
  expiringWithin?: unknown;
  expired?: unknown;
};

export type SmSecretExpirationFilter = {
  expiringWithinDays?: number;
  expired: boolean;
};

export function parseSmSecretExpirationFilter(
  input: SmSecretExpirationFilterInput = {},
):
  | { filter: SmSecretExpirationFilter; error?: undefined }
  | { filter?: undefined; error: Response } {
  const filter: SmSecretExpirationFilter = { expired: isSmFlagSet(input.expired) };
  if (input.expiringWithin != null && input.expiringWithin !== "") {
    const text = String(input.expiringWithin).trim();
    const days = Number(text);
    if (!/^\d+$/.test(text) || !Number.isSafeInteger(days) || days < 1) {
      return {
        error: Response.badRequest("`expiring-within` must be a whole number of days, 1 or more."),
      };
    }
    filter.expiringWithinDays = days;
  }
  return { filter };
}

function isSmFlagSet(value: unknown): boolean {
  if (typeof value === "string") {
    // `bw serve` passes query values as text; `?expired` and `?expired=true` both turn it on.
    return value.trim().toLowerCase() !== "false";
  }
  return value === true;
}

/**
 * Keeps the secrets the filter asks for. With both filters set a secret matching either is kept.
 * Secrets with no expiration date never match. An expired secret is not "expiring within".
 */
export function filterSmSecretsByExpiration<T extends { expiresAt?: string | null }>(
  secrets: T[],
  filter: SmSecretExpirationFilter,
  now: number = Date.now(),
): T[] {
  if (!filter.expired && filter.expiringWithinDays == null) {
    return secrets;
  }
  return secrets.filter((secret) => {
    const time = secret.expiresAt == null ? undefined : parseSmExpirationDate(secret.expiresAt);
    if (time === undefined) {
      return false;
    }
    if (time <= now) {
      return filter.expired;
    }
    return (
      filter.expiringWithinDays != null && time <= now + filter.expiringWithinDays * MS_PER_DAY
    );
  });
}
