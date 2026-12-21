import { ProductTierType } from "@bitwarden/common/billing/enums";

/**
 * Whether an organization can see the organization passkey report.
 *
 * The base flag gates the passkey directory endpoint, so nothing is available without it.
 * Families organizations get the report as soon as the base flag is on; every other plan
 * waits for the organization flag.
 */
export function canAccessOrgPasskeyReport(
  productTierType: ProductTierType | undefined,
  baseFlagEnabled: boolean,
  organizationsFlagEnabled: boolean,
): boolean {
  if (!baseFlagEnabled) {
    return false;
  }

  return organizationsFlagEnabled || productTierType === ProductTierType.Families;
}
