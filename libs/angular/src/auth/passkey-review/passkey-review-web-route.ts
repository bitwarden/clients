import { PasskeyReviewTarget } from "@bitwarden/common/auth/passkey-review";

/**
 * Web vault routes where the user manages each kind of passkey. Clients other than the web vault
 * open these routes in the web vault, because only the web vault can manage passkeys.
 */
export const PasskeyReviewWebRoute: Readonly<Record<PasskeyReviewTarget, string>> = Object.freeze({
  [PasskeyReviewTarget.Login]: "settings/security/passkeys",
  [PasskeyReviewTarget.TwoFactor]: "settings/security/two-factor",
});
