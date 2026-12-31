/**
 * Where a secret stands against its expiration date, as worked out by the server.
 * A secret with no expiration date has no status.
 */
export const SecretExpirationStatus = Object.freeze({
  Active: 0,
  ExpiringSoon: 1,
  Expired: 2,
} as const);
export type SecretExpirationStatus =
  (typeof SecretExpirationStatus)[keyof typeof SecretExpirationStatus];
