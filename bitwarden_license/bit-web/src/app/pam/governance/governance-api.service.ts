import type {
  GovernanceGatingGapResponse,
  GovernancePageResponse,
  GovernanceSummaryResponse,
} from "./responses/governance.response";

/** Inclusive; the server defaults a missing `end` to now and a missing `start` to 30 days before. */
export type GovernanceApiRange = { start?: Date; end?: Date };

export type GovernancePageRequest = {
  /** 1 to 500; the server defaults to 100. */
  pageSize?: number;
  /** As the previous page reported it; never constructed by the client. */
  continuationToken?: string;
};

/**
 * Reads the organization-wide PAM governance aggregates over raw HTTP, since the SDK has no
 * governance client. This is the second deliberate raw-HTTP exception beside
 * `AuditApiService`; see `../CLAUDE.md`. Every response carries ids and numbers only.
 *
 * A 403 means the caller lacks AccessReports, and a 404 means the feature is off for the
 * organization; both reject with the `ApiService` error and are branched on by status only.
 */
export abstract class GovernanceApiService {
  /** `GET /organizations/{orgId}/pam/governance/summary` */
  abstract getSummary(
    organizationId: string,
    range?: GovernanceApiRange,
  ): Promise<GovernanceSummaryResponse>;

  /** `GET .../gating-gaps`: items gated through one collection and ungated through another. */
  abstract listGatingGaps(
    organizationId: string,
    options?: GovernancePageRequest,
  ): Promise<GovernancePageResponse<GovernanceGatingGapResponse>>;
}
