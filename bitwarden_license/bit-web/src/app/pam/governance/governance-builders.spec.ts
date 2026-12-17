import { gapRowJson, summaryJson } from "../testing/governance-api-fixtures";

import { buildGatingGapRows, buildSnapshot } from "./governance-builders";
import {
  GovernanceGatingGapResponse,
  GovernanceSummaryResponse,
} from "./responses/governance.response";

const summary = (overrides: Record<string, unknown> = {}) =>
  new GovernanceSummaryResponse(summaryJson(overrides));

const build = (overrides: Record<string, unknown> = {}) =>
  buildSnapshot({ organizationId: "org-1", summary: summary(overrides) });

describe("buildSnapshot", () => {
  it("maps every figure from the summary and shows all of them when the server is complete", () => {
    const s = build();

    expect(s.coverage).toEqual({
      collections: { total: 42, governed: 30, ungoverned: 12, coveredOnlyByDisabledRule: 3 },
      items: { total: 900, governed: 700, ungoverned: 200 },
      rules: { total: 5, enabled: 4, disabled: 1, enabledWithoutCollections: 1 },
      sensitive: { total: 40, ungoverned: 6 },
    });
    expect(s.gatingGaps).toEqual({ count: 7, rows: null });
  });

  describe("completeness", () => {
    it("hides the sensitive figures, and only them, when credential access was not read in full", () => {
      const s = build({
        items: { ...(summaryJson().items as object), credentialAccessIncluded: false },
      });
      expect(s.coverage.sensitive).toBeNull();
      expect(s.coverage.items).toEqual({ total: 900, governed: 700, ungoverned: 200 });
    });

    it("treats a missing credentialAccessIncluded flag as incomplete", () => {
      const items = { ...(summaryJson().items as Record<string, unknown>) };
      delete items["credentialAccessIncluded"];
      expect(build({ items }).coverage.sensitive).toBeNull();
    });
  });
});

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
