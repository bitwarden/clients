import type { Organization } from "@bitwarden/common/admin-console/models/domain/organization";

/**
 * Query params on a link into an access rule, so that page leads its breadcrumb back to Access
 * coverage and returns there on cancel, save and delete.
 */
export const ACCESS_RULE_FROM_COVERAGE_PARAMS = { from: "coverage" } as const;

export function accessCoverageRoute(organizationId: string): string[] {
  return ["/organizations", organizationId, "pam", "access-coverage"];
}

/**
 * Deep links from findings into the existing pages. Each is `null` when the caller could not open
 * its target, so the template renders a link only when allowed. Actions are never re-implemented.
 */
export type GovernanceLinks = {
  accessRules: string[] | null;
  /** The create form; the page links here with `ACCESS_RULE_FROM_COVERAGE_PARAMS` to return after. */
  createAccessRule: string[] | null;
  accessRule: (ruleId: string) => string[] | null;
  /**
   * The organization vault, for a caller who can see every shared folder. An item opens there with
   * `?itemId=` and a shared folder with its filter param; the page never builds those from names.
   */
  vault: string[] | null;
};

export function governanceLinks(
  org: Pick<Organization, "id" | "canManageAccessRules" | "canViewAllCollections">,
): GovernanceLinks {
  const accessRules = org.canManageAccessRules
    ? ["/organizations", org.id, "pam", "access-rules"]
    : null;
  return {
    accessRules,
    createAccessRule: accessRules == null ? null : [...accessRules, "new"],
    accessRule: (ruleId) => (accessRules == null ? null : [...accessRules, ruleId]),
    // The vault's own route guard reads `canViewAllCollections`, which this page's access does not imply.
    vault: org.canViewAllCollections ? ["/organizations", org.id, "vault"] : null,
  };
}
