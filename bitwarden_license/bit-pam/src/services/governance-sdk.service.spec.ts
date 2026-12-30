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
import type { GatingGapView } from "@bitwarden/sdk-internal";

import { DefaultGovernanceSdkService } from "./governance-sdk.service";

describe("DefaultGovernanceSdkService", () => {
  let sdkService: MockSdkService;
  let accountService: AccountService;
  let logService: LogService;
  let service: DefaultGovernanceSdkService;

  const userId = "3f5a3c8a-3b1e-4c8a-9b1e-3b1e4c8a9b1e" as UserId;
  const organizationId = "6c1e4c8a-9b1e-4c8a-9b1e-3b1e4c8a9b1e" as OrganizationId;
  const gap = {
    cipherId: "9b1e4c8a-3b1e-4c8a-9b1e-3b1e4c8a9b1e",
    gatedCollectionIds: ["1b1e4c8a-3b1e-4c8a-9b1e-3b1e4c8a9b1e"],
    ungatedCollectionIds: ["2b1e4c8a-3b1e-4c8a-9b1e-3b1e4c8a9b1e"],
    gatingRuleIds: [],
  } as unknown as GatingGapView;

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

  describe("listGatingGaps", () => {
    it("calls governance().gating_gaps() with the organization id and returns the result", async () => {
      const governance = mockGovernanceClient();
      governance.gating_gaps.mockResolvedValue([gap]);

      const result = await service.listGatingGaps(organizationId);

      expect(governance.gating_gaps).toHaveBeenCalledWith(organizationId);
      expect(result).toEqual([gap]);
    });

    it("logs and rethrows on failure", async () => {
      const governance = mockGovernanceClient();
      const error = new Error("forbidden");
      governance.gating_gaps.mockRejectedValue(error);

      await expect(service.listGatingGaps(organizationId)).rejects.toBe(error);
      expect(logService.error).toHaveBeenCalled();
    });
  });
});
