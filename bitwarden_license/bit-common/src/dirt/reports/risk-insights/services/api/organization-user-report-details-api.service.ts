import { Injectable } from "@angular/core";

import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { ListResponse } from "@bitwarden/common/models/response/list.response";

import { OrganizationUserReportDetailsResponse } from "../../models";

@Injectable({ providedIn: "root" })
export class OrganizationUserReportDetailsApiService {
  constructor(private apiService: ApiService) {}

  /**
   * Returns every member of the organization, with the fields that reports read.
   * Users with the Access Reports permission can call it.
   * @param organizationId The organization to list members for
   */
  async getReportDetails(
    organizationId: string,
  ): Promise<ListResponse<OrganizationUserReportDetailsResponse>> {
    const response = await this.apiService.send(
      "GET",
      `/organizations/${organizationId}/users/report-details`,
      null,
      true,
      true,
    );
    return new ListResponse(response, OrganizationUserReportDetailsResponse);
  }
}
