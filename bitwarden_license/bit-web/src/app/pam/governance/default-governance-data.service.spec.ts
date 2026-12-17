import { mock } from "jest-mock-extended";

import { OrganizationId } from "@bitwarden/common/types/guid";

import { gapRowJson, gapsPageJson } from "../testing/governance-api-fixtures";

import {
  DefaultGovernanceDataService,
  GOVERNANCE_PAGE_CAP,
} from "./default-governance-data.service";
import { GovernanceApiService } from "./governance-api.service";
import {
  GovernanceGatingGapResponse,
  GovernancePageResponse,
} from "./responses/governance.response";

const ORG = "org-1" as OrganizationId;

const gapPage = (ids: string[], token: string | null = null, totalCount = ids.length) =>
  new GovernancePageResponse(
    gapsPageJson(
      ids.map((id) => gapRowJson(id)),
      token,
      totalCount,
    ),
    GovernanceGatingGapResponse,
  );
describe("DefaultGovernanceDataService", () => {
  let api: ReturnType<typeof mock<GovernanceApiService>>;
  let service: DefaultGovernanceDataService;

  beforeEach(() => {
    api = mock<GovernanceApiService>();
    service = new DefaultGovernanceDataService(api);
  });

  describe("gatingGaps", () => {
    it("follows the pages to completion", async () => {
      api.listGatingGaps
        .mockResolvedValueOnce(gapPage(["c1"], "t1", 2))
        .mockResolvedValueOnce(gapPage(["c2"], null, 2));
      const rows = await service.gatingGaps(ORG);
      expect(rows?.map((r) => r.cipherId)).toEqual(["c1", "c2"]);
    });

    it("keeps an item whose names cannot be resolved and its default collection path", async () => {
      api.listGatingGaps.mockResolvedValue(
        new GovernancePageResponse(
          gapsPageJson([gapRowJson("c1", { ungatedCollectionIds: ["default-col"] })]),
          GovernanceGatingGapResponse,
        ),
      );
      const rows = await service.gatingGaps(ORG);
      expect(rows).toEqual([
        expect.objectContaining({
          cipherId: "c1",
          cipherName: null,
          ungatedCollections: [{ id: "default-col", name: null }],
        }),
      ]);
    });

    it("is null when the list shifted between pages and an item repeats", async () => {
      api.listGatingGaps
        .mockResolvedValueOnce(gapPage(["c1", "c2"], "t1", 3))
        .mockResolvedValueOnce(gapPage(["c2", "c3"], null, 4));
      expect(await service.gatingGaps(ORG)).toBeNull();
    });

    it("is null when an item slipped between pages, so the rows fall short of the total", async () => {
      api.listGatingGaps
        .mockResolvedValueOnce(gapPage(["c1", "c2"], "t1", 4))
        .mockResolvedValueOnce(gapPage(["c4"], null, 4));
      expect(await service.gatingGaps(ORG)).toBeNull();
    });

    it("is null when the same item appears twice even if the total matches", async () => {
      api.listGatingGaps
        .mockResolvedValueOnce(gapPage(["c1", "c2"], "t1", 3))
        .mockResolvedValueOnce(gapPage(["c2"], null, 3));
      expect(await service.gatingGaps(ORG)).toBeNull();
    });

    it("is null when the cap is hit, so no partial list is shown", async () => {
      api.listGatingGaps.mockResolvedValue(gapPage(["c1"], "more"));
      expect(await service.gatingGaps(ORG)).toBeNull();
      expect(api.listGatingGaps).toHaveBeenCalledTimes(GOVERNANCE_PAGE_CAP);
    });

    it("is empty, not null, for no gaps", async () => {
      api.listGatingGaps.mockResolvedValue(gapPage([]));
      expect(await service.gatingGaps(ORG)).toEqual([]);
    });
  });
});
