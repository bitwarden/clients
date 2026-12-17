import { gapRowJson } from "../testing/governance-api-fixtures";

import { buildGatingGapRows } from "./governance-builders";
import { GovernanceGatingGapResponse } from "./responses/governance.response";

describe("buildGatingGapRows", () => {
  it("keeps ids and ordering, with every name null for local resolution", () => {
    const rows = buildGatingGapRows([
      {
        data: [
          new GovernanceGatingGapResponse(gapRowJson("c1")),
          new GovernanceGatingGapResponse(
            gapRowJson("c2", { gatedCollectionIds: ["g1", "g2"], gatingRuleIds: [] }),
          ),
        ],
      },
    ]);

    expect(rows.map((r) => r.cipherId)).toEqual(["c1", "c2"]);
    expect(rows[1].gatedCollections).toEqual([
      { id: "g1", name: null },
      { id: "g2", name: null },
    ]);
    expect(rows[1].rules).toEqual([]);
    expect(rows[0].cipherName).toBeNull();
    expect(rows[0].ungatedCollections).toEqual([
      { id: "7a2e9a4b-5c3d-4e1f-a8b7-9c0d1e2f3a44", name: null },
    ]);
  });
});
