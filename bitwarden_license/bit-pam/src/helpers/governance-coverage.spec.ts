import { buildCoverageView, coveredPercent, GovernanceSummary } from "./governance-coverage";

function summary(overrides: Partial<GovernanceSummary> = {}): GovernanceSummary {
  return {
    collections: { total: 3, gated: 1, ungated: 2 },
    items: { total: 9, gated: 4, ungated: 5, gapped: 2 },
    rules: { enabled: 2 },
    ...overrides,
  };
}

function readyTiles(input: GovernanceSummary) {
  const view = buildCoverageView(input);
  if (view.kind !== "ready") {
    throw new Error(`expected a ready view, got ${view.kind}`);
  }
  return view.tiles;
}

describe("coveredPercent", () => {
  it.each([
    [1, 3, 33],
    [4, 9, 44],
    [1, 2, 50],
    [2, 3, 67],
  ])("rounds %i of %i to %i", (covered, total, expected) => {
    expect(coveredPercent(covered, total)).toBe(expected);
  });

  it("shows 100 only when everything is covered", () => {
    expect(coveredPercent(5, 5)).toBe(100);
    expect(coveredPercent(999, 1000)).toBe(99);
    expect(coveredPercent(1995, 2000)).toBe(99);
  });

  it("shows 0 only when nothing is covered", () => {
    expect(coveredPercent(0, 5)).toBe(0);
    expect(coveredPercent(1, 1000)).toBe(1);
    expect(coveredPercent(1, 201)).toBe(1);
  });
});

describe("buildCoverageView", () => {
  it("reads no enabled rules as the no-rules state", () => {
    expect(buildCoverageView(summary({ rules: { enabled: 0 } }))).toEqual({ kind: "noRules" });
  });

  it("builds the three tiles for the Figma example", () => {
    expect(buildCoverageView(summary())).toEqual({
      kind: "ready",
      tiles: [
        {
          id: "gaps",
          labelKey: "pamCoverageGaps",
          value: 2,
          unit: "count",
          subLabelKey: "pamCoverageAcrossSharedFoldersSingular",
          subLabelArgs: [1],
        },
        {
          id: "sharedFolders",
          labelKey: "pamCoverageSharedFoldersCovered",
          value: 33,
          unit: "percent",
          subLabelKey: "pamCoverageSharedFolderCount",
          subLabelArgs: [1, 3],
        },
        {
          id: "items",
          labelKey: "pamCoverageItemsCovered",
          value: 44,
          unit: "percent",
          subLabelKey: "pamCoverageItemCount",
          subLabelArgs: [4, 9],
        },
      ],
    });
  });

  it("counts the gated shared folders in the gaps sub-label, using the singular for one", () => {
    const [gaps] = readyTiles(
      summary({
        collections: { total: 3, gated: 1, ungated: 2 },
        items: { total: 9, gated: 7, ungated: 2, gapped: 2 },
      }),
    );

    expect(gaps.subLabelKey).toBe("pamCoverageAcrossSharedFoldersSingular");
    expect(gaps.subLabelArgs).toEqual([1]);
  });

  it("counts the gated shared folders in the gaps sub-label, using the plural for several", () => {
    const [gaps] = readyTiles(
      summary({
        collections: { total: 3, gated: 2, ungated: 1 },
        items: { total: 9, gated: 7, ungated: 2, gapped: 2 },
      }),
    );

    expect(gaps.subLabelKey).toBe("pamCoverageAcrossSharedFolders");
    expect(gaps.subLabelArgs).toEqual([2]);
  });

  it("reports no gaps as zero, all covered", () => {
    const covered = summary({
      collections: { total: 3, gated: 3, ungated: 0 },
      items: { total: 9, gated: 9, ungated: 0, gapped: 0 },
    });

    expect(buildCoverageView(covered)).toMatchObject({ kind: "ready" });
    const [gaps, folders, items] = readyTiles(covered);
    expect(gaps).toMatchObject({ value: 0, subLabelKey: "pamCoverageAllItemsCovered" });
    expect(gaps.subLabelArgs).toEqual([]);
    expect(folders.value).toBe(100);
    expect(items.value).toBe(100);
  });

  it("uses the singular counts for a single shared folder and item", () => {
    const [, folders, items] = readyTiles(
      summary({
        collections: { total: 1, gated: 1, ungated: 0 },
        items: { total: 1, gated: 1, ungated: 0, gapped: 0 },
      }),
    );

    expect(folders.subLabelKey).toBe("pamCoverageSharedFolderCountSingular");
    expect(items.subLabelKey).toBe("pamCoverageItemCountSingular");
  });

  it("shows the three tiles together, in order", () => {
    expect(readyTiles(summary()).map((tile) => tile.id)).toEqual([
      "gaps",
      "sharedFolders",
      "items",
    ]);
  });

  it.each([
    ["no shared folders and no items", { total: 0, gated: 0, ungated: 0 }, 0],
    ["no shared folders", { total: 0, gated: 0, ungated: 0 }, 9],
    ["no items", { total: 3, gated: 1, ungated: 2 }, 0],
  ])("shows no tile at all with %s", (_name, collections, itemTotal) => {
    const view = buildCoverageView(
      summary({
        collections,
        items: { total: itemTotal, gated: 0, ungated: itemTotal, gapped: 0 },
      }),
    );

    expect(view).toMatchObject({ kind: "ready", tiles: [] });
  });

  it("caps and floors the percentages", () => {
    const [, folders, items] = readyTiles(
      summary({
        collections: { total: 1000, gated: 999, ungated: 1 },
        items: { total: 1000, gated: 1, ungated: 999, gapped: 2 },
      }),
    );

    expect(folders.value).toBe(99);
    expect(items.value).toBe(1);
  });
});
