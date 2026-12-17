import { BaseResponse } from "@bitwarden/common/models/response/base.response";

/**
 * The wire shapes of `organizations/{orgId}/pam/governance/*`. Ids and numbers only: the server
 * never returns a collection, item or rule name, so names are resolved locally.
 */

const num = (value: unknown): number => (typeof value === "number" ? value : 0);

export class GovernanceGatingGapResponse extends BaseResponse {
  cipherId: string;
  gatedCollectionIds: string[];
  ungatedCollectionIds: string[];
  gatingRuleIds: string[];

  constructor(response: unknown) {
    super(response);
    this.cipherId = this.getResponseProperty("CipherId");
    this.gatedCollectionIds = this.getResponseProperty("GatedCollectionIds") ?? [];
    this.ungatedCollectionIds = this.getResponseProperty("UngatedCollectionIds") ?? [];
    this.gatingRuleIds = this.getResponseProperty("GatingRuleIds") ?? [];
  }
}

/**
 * A governance list page: `totalCount` is the size of the whole filtered list, a null
 * `continuationToken` marks the last page.
 */
export class GovernancePageResponse<T> extends BaseResponse {
  data: T[];
  continuationToken: string | null;
  totalCount: number;

  constructor(response: unknown, t: new (dataResponse: unknown) => T) {
    super(response);
    const data = this.getResponseProperty("Data");
    this.data = Array.isArray(data) ? data.map((d) => new t(d)) : [];
    this.continuationToken = this.getResponseProperty("ContinuationToken") ?? null;
    this.totalCount = num(this.getResponseProperty("TotalCount"));
  }
}
