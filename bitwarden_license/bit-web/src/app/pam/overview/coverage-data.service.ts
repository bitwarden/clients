import { OrganizationId } from "@bitwarden/common/types/guid";

/**
 * One coverage gap as the server returns it: an item an enabled access rule governs in one shared
 * folder that is still reachable, ungoverned, through another. Ids only, never names; the page
 * resolves names from local vault state.
 *
 * Mirrors the server's `GovernanceGatingGapResponseModel`.
 */
export type CoverageGapResponse = {
  cipherId: string;
  /** The item's shared folders that an enabled rule governs. */
  gatedCollectionIds: string[];
  /** The item's shared folders that no enabled rule governs: the routes around the rule. */
  ungatedCollectionIds: string[];
  /** The enabled rules governing `gatedCollectionIds`. Not shown on the page yet. */
  gatingRuleIds: string[];
};

/**
 * Reads the organization's coverage gaps. The whole list arrives in one response, with no paging,
 * because the page sorts, searches and filters it in full.
 *
 * Provided by the page. Until the server endpoint is deployed, the page provides
 * `MockCoverageDataService`; swap that provider for an SDK-backed implementation once it is (PAM
 * calls go through the SDK, never HTTP; see this folder's CLAUDE.md).
 */
export abstract class CoverageDataService {
  abstract getCoverageGaps(organizationId: OrganizationId): Promise<CoverageGapResponse[]>;
}
