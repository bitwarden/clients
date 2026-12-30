import { OrganizationId } from "@bitwarden/common/types/guid";

import type { GovernanceSummary } from "../helpers/governance-coverage";

/**
 * Errors surface as the SDK's flat `GovernanceError` (a 403 and a 404 both as variant `Api`), not
 * `ErrorResponse`.
 */
export abstract class GovernanceSdkService {
  abstract getSummary(organizationId: OrganizationId): Promise<GovernanceSummary>;
}
