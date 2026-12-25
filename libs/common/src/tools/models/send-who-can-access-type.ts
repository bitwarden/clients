/**
 * The auth type a Send must use under the Send Controls policy.
 *
 * Values must be declared from least to most restrictive. `effectiveWhoCanAccess` in
 * `libs/common/src/tools/send/send-controls-policy.ts` resolves multiple organizations' policies by
 * taking the highest value, so a new value that is not strictly more restrictive than the one before
 * it (for example "password or email") will break that logic and requires updating that helper.
 */
export const WhoCanAccessType = Object.freeze({
  /** Allow any auth type on Sends */
  Any: 0,
  /** Require password protection on Sends */
  PasswordProtected: 1,
  /** Require email verification on Sends */
  SpecificPeople: 2,
} as const);
export type WhoCanAccessType = (typeof WhoCanAccessType)[keyof typeof WhoCanAccessType];
