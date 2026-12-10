import { SafeInjectionToken } from "@bitwarden/ui-common";

/**
 * Whether this client offers the "Specific people" (email verification) option in the Send form's
 * "Who can view" dropdown to free users, with a Premium badge that opens the upgrade dialog.
 * Provide `true` to opt in; clients that don't provide it keep hiding the option from free users.
 */
export const SEND_SPECIFIC_PEOPLE_UPGRADE_ENABLED = new SafeInjectionToken<boolean>(
  "SEND_SPECIFIC_PEOPLE_UPGRADE_ENABLED",
);
