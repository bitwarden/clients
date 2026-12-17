import { of } from "rxjs";

import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";

import { gapRowJson, gapsPageJson, summaryJson } from "../testing/governance-api-fixtures";

import { DefaultGovernanceApiService } from "./default-governance-api.service";

const ORG = "org-1";

describe("DefaultGovernanceApiService", () => {
  let apiService: { send: jest.Mock };
  let service: DefaultGovernanceApiService;

  beforeEach(() => {
    apiService = { send: jest.fn() };
    service = new DefaultGovernanceApiService(
      apiService as unknown as ApiService,
      { activeAccount$: of({ id: "user-1" }) } as unknown as AccountService,
    );
  });

  const path = () => apiService.send.mock.calls[0][1] as string;
  const query = () => new URLSearchParams(path().split("?")[1] ?? "");

  it("reads the summary authenticated for the active account, with no query for no range", async () => {
    apiService.send.mockResolvedValue(summaryJson());

    const summary = await service.getSummary(ORG);

    expect(apiService.send).toHaveBeenCalledWith(
      "GET",
      `/organizations/${ORG}/pam/governance/summary`,
      null,
      "user-1",
      true,
    );
    expect(summary.gatingGaps.count).toBe(7);
  });

  it("sends the range as ISO timestamps", async () => {
    apiService.send.mockResolvedValue(summaryJson());
    await service.getSummary(ORG, {
      start: new Date("2026-10-04T12:00:00Z"),
      end: new Date("2026-11-03T12:00:00Z"),
    });
    expect(query().get("start")).toBe("2026-10-04T12:00:00.000Z");
    expect(query().get("end")).toBe("2026-11-03T12:00:00.000Z");
  });

  it("reads gating gaps with no range, since the route takes none", async () => {
    apiService.send.mockResolvedValue(gapsPageJson([gapRowJson("c1")]));

    const page = await service.listGatingGaps(ORG, { pageSize: 500 });

    expect(path()).toBe(`/organizations/${ORG}/pam/governance/gating-gaps?pageSize=500`);
    expect(page.data[0].gatingRuleIds).toEqual(["c8e4a1d2-3b5f-4a6c-9d7e-0f1a2b3c4d55"]);
    expect(page.continuationToken).toBeNull();
  });

  it("lets a refusal reach the caller", async () => {
    apiService.send.mockRejectedValue({ statusCode: 403 });
    await expect(service.getSummary(ORG)).rejects.toEqual({ statusCode: 403 });
  });
});
