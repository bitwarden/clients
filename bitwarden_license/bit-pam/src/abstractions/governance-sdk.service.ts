import { OrganizationId } from "@bitwarden/common/types/guid";

import type { GatingGapView } from "./governance";

/**
 * The organization-wide governance reads behind the Coverage page. Ids only, never names.
 *
 * Errors surface as the SDK's flat `GovernanceError`, not `ErrorResponse`.
 */
export abstract class GovernanceSdkService {
  /**
   * The organization's gating gaps: items an enabled access rule governs through one shared folder
   * that stay reachable, ungoverned, through another. The whole list, ordered by item id.
   */
  abstract listGatingGaps(organizationId: OrganizationId): Promise<GatingGapView[]>;
}
