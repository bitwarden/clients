/**
 * The kind of passkey that the user should review. Each kind has its own management page.
 */
export const PasskeyReviewTarget = Object.freeze({
  /** Passkeys that the user logs in with. */
  Login: "login",
  /** Passkeys that the user uses for two-step login. */
  TwoFactor: "twoFactor",
} as const);
export type PasskeyReviewTarget = (typeof PasskeyReviewTarget)[keyof typeof PasskeyReviewTarget];
