import { mock } from "jest-mock-extended";

import { ApiService } from "@bitwarden/common/abstractions/api.service";

import { OrganizationUserReportDetailsApiService } from "./organization-user-report-details-api.service";

describe("OrganizationUserReportDetailsApiService", () => {
  const organizationId = "a1b2c3d4-0000-4000-8000-000000000001";
  const apiService = mock<ApiService>();
  let service: OrganizationUserReportDetailsApiService;

  beforeEach(() => {
    jest.resetAllMocks();
    service = new OrganizationUserReportDetailsApiService(apiService);
  });

  it("getReportDetails sends an authenticated GET to the report-details endpoint", async () => {
    apiService.send.mockResolvedValue({ data: [] });

    await service.getReportDetails(organizationId);

    expect(apiService.send).toHaveBeenCalledWith(
      "GET",
      `/organizations/${organizationId}/users/report-details`,
      null,
      true,
      true,
    );
  });

  it("getReportDetails maps every member in the response", async () => {
    apiService.send.mockResolvedValue({
      data: [
        {
          id: "member-1",
          userId: "user-1",
          name: "Ada Lovelace",
          email: "ada@example.com",
          avatarColor: "#175ddc",
          twoFactorEnabled: true,
          usesKeyConnector: false,
          resetPasswordEnrolled: true,
          groups: ["group-1", "group-2"],
        },
        { id: "member-2", userId: null, name: null, email: "invited@example.com" },
      ],
    });

    const result = await service.getReportDetails(organizationId);

    expect(result.data).toHaveLength(2);
    expect(result.data[0]).toMatchObject({
      id: "member-1",
      userId: "user-1",
      name: "Ada Lovelace",
      email: "ada@example.com",
      avatarColor: "#175ddc",
      twoFactorEnabled: true,
      usesKeyConnector: false,
      resetPasswordEnrolled: true,
      groups: ["group-1", "group-2"],
    });
  });

  it("getReportDetails uses false and an empty group list when the response leaves them out", async () => {
    apiService.send.mockResolvedValue({
      data: [{ id: "member-2", userId: null, name: null, email: "invited@example.com" }],
    });

    const [member] = (await service.getReportDetails(organizationId)).data;

    expect(member).toMatchObject({
      name: null,
      twoFactorEnabled: false,
      usesKeyConnector: false,
      resetPasswordEnrolled: false,
      groups: [],
    });
  });
});
