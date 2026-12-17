import { of } from "rxjs";

import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";

import { gapRowJson, gapsPageJson } from "../testing/governance-api-fixtures";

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

  it("reads gating gaps with no range, since the route takes none", async () => {
    apiService.send.mockResolvedValue(gapsPageJson([gapRowJson("c1")]));

    const page = await service.listGatingGaps(ORG, { pageSize: 500 });

    expect(path()).toBe(`/organizations/${ORG}/pam/governance/gating-gaps?pageSize=500`);
    expect(page.data[0].gatingRuleIds).toEqual(["c8e4a1d2-3b5f-4a6c-9d7e-0f1a2b3c4d55"]);
    expect(page.continuationToken).toBeNull();
  });

  it("lets a refusal reach the caller", async () => {
    apiService.send.mockRejectedValue({ statusCode: 403 });
    await expect(service.listGatingGaps(ORG)).rejects.toEqual({ statusCode: 403 });
  });
});
