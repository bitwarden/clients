import type { OrganizationId } from "@bitwarden/common/types/guid";

import type { GatingGapRow, GovernanceSnapshot } from "../governance/governance";

/**
 * The Access coverage page's data seam, backed by the organization-wide governance API. Every
 * figure is complete or `null`: a section the server withholds, a flag that says it is
 * incomplete, or a paged list that cannot be followed to its end all hide the metric rather than
 * show part of it. Names are never returned by the server and stay `null` here; the page service
 * resolves them from local vault state. Errors are dropped on purpose: they can carry names.
 */
export abstract class GovernanceDataService {
  /**
   * The coverage summary. `null` when the organization has no governance (404) or the caller may
   * not read it (403), so the page can hide itself. Any other failure rejects.
   */
  abstract snapshot(organizationId: OrganizationId): Promise<GovernanceSnapshot | null>;

  /** Every item with a gating gap, or `null` if the list cannot be completed. */
  abstract gatingGaps(organizationId: OrganizationId): Promise<GatingGapRow[] | null>;
}
