import { Observable, of, switchMap } from "rxjs";

import {
  EmergencyAccessStatusType,
  EmergencyAccessType,
} from "@bitwarden/angular/auth/emergency-access";
import { canAccessEmergencyAccess } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BadgeVariant } from "@bitwarden/components";

export type EmergencyAccessStatusBadge = Readonly<{
  labelKey: string;
  variant: BadgeVariant;
}>;

/**
 * Whether the active account may use emergency access. Mirrors the web route guard
 * (`organizationPolicyGuard(canAccessEmergencyAccess)`), which hides the feature when the
 * automatic user confirmation policy applies to the user.
 */
export function emergencyAccessAvailable$(
  accountService: AccountService,
  policyService: PolicyService,
): Observable<boolean> {
  return accountService.activeAccount$.pipe(
    switchMap((account) =>
      account == null ? of(false) : canAccessEmergencyAccess(account.id, policyService),
    ),
  );
}

/** Status badge for a contact in the "Trusted emergency contacts" list (same states as web). */
export function trustedContactStatusBadge(
  status: EmergencyAccessStatusType,
): EmergencyAccessStatusBadge | null {
  switch (status) {
    case EmergencyAccessStatusType.Invited:
      return { labelKey: "invited", variant: "subtle" };
    case EmergencyAccessStatusType.Accepted:
      return { labelKey: "needsConfirmation", variant: "warning" };
    case EmergencyAccessStatusType.RecoveryInitiated:
      return { labelKey: "emergencyAccessRecoveryInitiated", variant: "warning" };
    case EmergencyAccessStatusType.RecoveryApproved:
      return { labelKey: "emergencyAccessRecoveryApproved", variant: "primary" };
    default:
      return null;
  }
}

/** Status badge for a grantor in the "Designated as emergency contact" list (same states as web). */
export function granteeStatusBadge(
  status: EmergencyAccessStatusType,
): EmergencyAccessStatusBadge | null {
  switch (status) {
    case EmergencyAccessStatusType.Invited:
      return { labelKey: "invited", variant: "primary" };
    case EmergencyAccessStatusType.Accepted:
      return { labelKey: "needsConfirmation", variant: "warning" };
    case EmergencyAccessStatusType.RecoveryInitiated:
      return { labelKey: "emergencyAccessRecoveryInitiated", variant: "warning" };
    case EmergencyAccessStatusType.RecoveryApproved:
      return { labelKey: "emergencyAccessRecoveryApproved", variant: "success" };
    default:
      return null;
  }
}

/** i18n key for the access level of an emergency access relationship. */
export function accessLevelKey(
  type: EmergencyAccessType,
): "emergencyAccessViewAccessVfo1" | "emergencyAccessTakeoverAccessVfo1" {
  return type === EmergencyAccessType.Takeover
    ? "emergencyAccessTakeoverAccessVfo1"
    : "emergencyAccessViewAccessVfo1";
}
