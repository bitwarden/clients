// Polyfills Symbol.dispose for `using ref = sdk.take()`; not reliably present in jsdom.
if (!(Symbol as any).dispose) {
  (Symbol as any).dispose = Symbol("Symbol.dispose");
}

import { mock } from "jest-mock-extended";
import { of } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { MockSdkService } from "@bitwarden/common/platform/spec/mock-sdk.service";
import { OrganizationId, UserId } from "@bitwarden/common/types/guid";
import type { GovernanceSummaryView } from "@bitwarden/sdk-internal";

import { DefaultGovernanceSdkService } from "./default-governance-sdk.service";

describe("DefaultGovernanceSdkService", () => {
  let sdkService: MockSdkService;
  let accountService: AccountService;
  let logService: LogService;
  let service: DefaultGovernanceSdkService;

  const userId = "3f5a3c8a-3b1e-4c8a-9b1e-3b1e4c8a9b1e" as UserId;
  const organizationId = "6c1e4c8a-9b1e-4c8a-9b1e-3b1e4c8a9b1e" as OrganizationId;

  const summaryView: GovernanceSummaryView = {
    collections: { total: 3, gated: 1, ungated: 2 },
    items: { total: 9, gated: 4, ungated: 5, gapped: 2 },
    rules: { enabled: 2 },
  };

  beforeEach(() => {
    sdkService = new MockSdkService();
    accountService = { activeAccount$: of({ id: userId }) } as unknown as AccountService;
    logService = mock<LogService>();
    service = new DefaultGovernanceSdkService(sdkService, accountService, logService);
  });

  /** Deep-mocks the `client.commercial().pam().governance()` chain for the logged-in user. */
  function mockGovernanceClient() {
    const client = sdkService.simulate.userLogin(userId);
    return client.commercial.mockDeep().pam.mockDeep().governance.mockDeep();
  }

  describe("getSummary", () => {
    it("calls governance().get_summary() with the organization id and returns the result", async () => {
      const governance = mockGovernanceClient();
      governance.get_summary.mockResolvedValue(summaryView);

      const result = await service.getSummary(organizationId);

      expect(governance.get_summary).toHaveBeenCalledWith(organizationId);
      expect(result).toEqual(summaryView);
    });

    it("logs and rethrows on failure", async () => {
      const governance = mockGovernanceClient();
      const error = new Error("forbidden");
      governance.get_summary.mockRejectedValue(error);

      await expect(service.getSummary(organizationId)).rejects.toBe(error);
      expect(logService.error).toHaveBeenCalled();
    });
  });
});
