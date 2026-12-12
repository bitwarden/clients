import type { Organization } from "@bitwarden/common/admin-console/models/domain/organization";

/**
 * Who may open the Governance page: owners, admins and custom users with AccessReports, in a
 * PAM-enabled organization. Providers are excluded because `isAdmin` counts them as owners.
 * `apps/web`'s nav slot repeats this predicate, since OSS cannot import bit-web.
 */
export const governanceAccess = (org: Organization): boolean =>
  org.usePam && org.canAccessReports && !org.isProviderUser;
