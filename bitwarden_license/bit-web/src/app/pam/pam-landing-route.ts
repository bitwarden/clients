import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";

/**
 * The first section the member can reach, in side-nav order, rather than a static redirect that
 * would bounce anyone lacking that section's permission. Undefined when they reach none.
 *
 * `coverageEnabled` is the `PamGovernanceCoverage` flag. This function is synchronous and cannot
 * read it, so `pamLandingGuard` does and passes it in. Remove it with the flag.
 */
export function pamLandingRoute(
  organization: Organization,
  coverageEnabled: boolean,
): string | undefined {
  if (organization.canManageAccessRules) {
    return "access-rules";
  }
  if (organization.usePam && organization.canAccessEventLogs && !organization.isProviderUser) {
    return "audit";
  }
  if (organization.canManageRotation) {
    return "rotation";
  }
  // Last, so it only catches a member who can open nothing else (AccessReports alone). Skipped
  // while the flag is off, so they are not sent to a page its route guard would refuse.
  if (coverageEnabled && organization.canAccessCoverage) {
    return "access-coverage";
  }
  return undefined;
}
