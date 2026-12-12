import { firstValueFrom } from "rxjs";

import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";

import {
  GovernanceApiRange,
  GovernanceApiService,
  GovernancePageRequest,
} from "./governance-api.service";
import {
  GovernanceGatingGapResponse,
  GovernancePageResponse,
  GovernanceSummaryResponse,
} from "./responses/governance.response";

/** See {@link GovernanceApiService} for why this speaks HTTP rather than SDK. */
export class DefaultGovernanceApiService implements GovernanceApiService {
  constructor(
    private apiService: ApiService,
    private accountService: AccountService,
  ) {}

  async getSummary(
    organizationId: string,
    range: GovernanceApiRange = {},
  ): Promise<GovernanceSummaryResponse> {
    return new GovernanceSummaryResponse(
      await this.get(organizationId, "summary", rangeQuery(range)),
    );
  }

  async listGatingGaps(
    organizationId: string,
    options: GovernancePageRequest = {},
  ): Promise<GovernancePageResponse<GovernanceGatingGapResponse>> {
    const params = new URLSearchParams();
    appendPage(params, options);
    return new GovernancePageResponse(
      await this.get(organizationId, "gating-gaps", params),
      GovernanceGatingGapResponse,
    );
  }

  private async get(organizationId: string, route: string, params: URLSearchParams) {
    const userId = await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId));
    const query = params.toString();
    return this.apiService.send(
      "GET",
      `/organizations/${organizationId}/pam/governance/${route}${query === "" ? "" : `?${query}`}`,
      null,
      userId,
      true,
    );
  }
}

function rangeQuery(range: GovernanceApiRange): URLSearchParams {
  const params = new URLSearchParams();
  if (range.start != null) {
    params.append("start", range.start.toISOString());
  }
  if (range.end != null) {
    params.append("end", range.end.toISOString());
  }
  return params;
}

function appendPage(params: URLSearchParams, page: GovernancePageRequest): void {
  if (page.pageSize != null) {
    params.append("pageSize", String(page.pageSize));
  }
  if (page.continuationToken != null) {
    params.append("continuationToken", page.continuationToken);
  }
}
