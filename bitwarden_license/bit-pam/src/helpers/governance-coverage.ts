/**
 * The governance summary the SDK returns (`GovernanceSummaryView`), kept as a plain type so this
 * package stays free of runtime SDK imports. The server says "gated" and "ungated" where the epic
 * says governed and ungoverned and the UI says "covered", and "collections" where the UI says
 * "shared folders". Every count is a non-negative integer.
 */
export type GovernanceSummary = {
  collections: { total: number; gated: number; ungated: number };
  /** `gapped`: in at least one gated and at least one ungated shared folder. */
  items: { total: number; gated: number; ungated: number; gapped: number };
  /** Active rules only. */
  rules: { enabled: number };
};

export type CoverageTileId = "gaps" | "sharedFolders" | "items";

/** Keys and numbers only; the view translates them. */
export type CoverageTile = {
  id: CoverageTileId;
  labelKey: string;
  value: number;
  unit: "count" | "percent";
  subLabelKey: string;
  subLabelArgs: [] | [number] | [number, number];
};

export type CoverageView = { kind: "noRules" } | { kind: "ready"; tiles: CoverageTile[] };

/**
 * Rounds to the nearest whole percent, but never claims 100% while anything is uncovered, nor 0%
 * once anything is covered.
 */
export function coveredPercent(covered: number, total: number): number {
  if (covered >= total) {
    return 100;
  }
  if (covered <= 0) {
    return 0;
  }
  return Math.min(99, Math.max(1, Math.round((covered / total) * 100)));
}

/** No enabled rules reads as "no rules yet", whether none exist or every one is disabled. */
export function buildCoverageView(summary: GovernanceSummary): CoverageView {
  if (summary.rules.enabled === 0) {
    return { kind: "noRules" };
  }

  const { collections, items } = summary;
  const hasGaps = items.gapped > 0;

  // With no shared folder or no item there is nothing to measure, so none of the three tiles
  // means anything; they show together or not at all.
  if (collections.total === 0 || items.total === 0) {
    return { kind: "ready", tiles: [] };
  }

  const tiles: CoverageTile[] = [
    {
      id: "gaps",
      labelKey: "pamCoverageGaps",
      value: items.gapped,
      unit: "count",
      subLabelKey: !hasGaps
        ? "pamCoverageAllItemsCovered"
        : collections.gated === 1
          ? "pamCoverageAcrossSharedFoldersSingular"
          : "pamCoverageAcrossSharedFolders",
      subLabelArgs: hasGaps ? [collections.gated] : [],
    },
    {
      id: "sharedFolders",
      labelKey: "pamCoverageSharedFoldersCovered",
      value: coveredPercent(collections.gated, collections.total),
      unit: "percent",
      subLabelKey:
        collections.total === 1
          ? "pamCoverageSharedFolderCountSingular"
          : "pamCoverageSharedFolderCount",
      subLabelArgs: [collections.gated, collections.total],
    },
    {
      id: "items",
      labelKey: "pamCoverageItemsCovered",
      value: coveredPercent(items.gated, items.total),
      unit: "percent",
      subLabelKey: items.total === 1 ? "pamCoverageItemCountSingular" : "pamCoverageItemCount",
      subLabelArgs: [items.gated, items.total],
    },
  ];

  return { kind: "ready", tiles };
}
