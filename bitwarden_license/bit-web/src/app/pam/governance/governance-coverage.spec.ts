import {
  allHiddenSnapshot,
  coverageGapRows,
  coverageGapsSnapshot,
  gatingGapsUnavailableSnapshot,
  noRulesSnapshot,
  snapshot,
} from "../testing/governance-fixtures";

import type { GatingGapRow, NamedRef } from "./governance";
import {
  CoverageLabels,
  buildCoverageSummary,
  buildFolderOptions,
  compareCoverageRows,
  coverageStat,
  deriveCoverageState,
  filterCoverageRows,
  splitFolders,
} from "./governance-coverage";

const labels: CoverageLabels = {
  item: (row) => row.cipherName ?? `item-${row.cipherId.slice(-1)}`,
  folder: (ref) => ref.name ?? `folder-${ref.id.slice(0, 4)}`,
};

const noFolders: ReadonlySet<string> = new Set();
const names = (rows: GatingGapRow[]) => rows.map((r) => labels.item(r));

describe("coverageStat", () => {
  test.each([
    [0, 0, null],
    [0, -1, null],
    [1, 3, { covered: 1, total: 3, percent: 33 }],
    [2, 3, { covered: 2, total: 3, percent: 67 }],
    [4, 8, { covered: 4, total: 8, percent: 50 }],
    [47, 56, { covered: 47, total: 56, percent: 84 }],
    [56, 56, { covered: 56, total: 56, percent: 100 }],
    [0, 5, { covered: 0, total: 5, percent: 0 }],
  ])("coverageStat(%p, %p) is %p", (covered, total, expected) => {
    expect(coverageStat(covered, total)).toEqual(expected);
  });
});

describe("buildCoverageSummary", () => {
  it("derives every figure when all are present", () => {
    expect(buildCoverageSummary(snapshot())).toEqual({
      gaps: 2,
      gapFolders: 2,
      folders: { covered: 6, total: 10, percent: 60 },
      items: { covered: 90, total: 120, percent: 75 },
    });
  });

  it("hides only the figures the server withheld", () => {
    const base = snapshot();
    const summary = buildCoverageSummary(
      snapshot({ coverage: { ...base.coverage, collections: null }, gatingGaps: null }),
    );

    expect(summary.gaps).toBeNull();
    expect(summary.folders).toBeNull();
    expect(summary.items).toEqual({ covered: 90, total: 120, percent: 75 });
  });

  it("hides every figure, with no zero substituted, when nothing was computed", () => {
    expect(buildCoverageSummary(allHiddenSnapshot())).toEqual({
      gaps: null,
      gapFolders: null,
      folders: null,
      items: null,
    });
  });

  it("keeps a real zero count of gaps", () => {
    expect(buildCoverageSummary(snapshot({ gatingGaps: { count: 0, rows: [] } })).gaps).toBe(0);
  });
});

describe("deriveCoverageState", () => {
  const rows = coverageGapRows();
  const base = {
    rows,
    filteredCount: rows.length,
    search: "",
    selectedFolderIds: noFolders,
    rulesTotal: 3 as number | null,
  };

  test.each([
    ["rows are unavailable", { rows: null }, "unavailable"],
    ["the read failed", { rows: null, failed: true }, "error"],
    ["the read failed wins over no rules", { rows: null, rulesTotal: 0, failed: true }, "error"],
    ["a failure flag is stale beside rows", { failed: true }, "ready"],
    ["unavailable wins over no rules", { rows: null, rulesTotal: 0 }, "unavailable"],
    ["the organization has no rules", { rulesTotal: 0 }, "no-rules"],
    ["the rule count is hidden", { rulesTotal: null }, "ready"],
    ["there are no gaps and no filters", { rows: [], filteredCount: 0 }, "no-gaps"],
    ["a blank search is not a filter", { rows: [], filteredCount: 0, search: "   " }, "no-gaps"],
    ["a search matches nothing", { filteredCount: 0, search: "zzz" }, "no-search"],
    [
      "a folder filter matches nothing",
      { filteredCount: 0, selectedFolderIds: new Set(["a"]) },
      "no-filter",
    ],
    [
      "a folder filter and a search match nothing",
      { filteredCount: 0, search: "zzz", selectedFolderIds: new Set(["a"]) },
      "no-filter",
    ],
    ["rows are shown", {}, "ready"],
  ])("when %s the state is %s", (_name, override, expected) => {
    expect(deriveCoverageState({ ...base, ...override })).toBe(expected);
  });

  it("derives no-rules from the snapshot and ready from the populated one", () => {
    const state = (s: ReturnType<typeof snapshot>) =>
      deriveCoverageState({
        rows: s.gatingGaps?.rows ?? null,
        filteredCount: s.gatingGaps?.rows?.length ?? 0,
        search: "",
        selectedFolderIds: noFolders,
        rulesTotal: s.coverage.rules?.total ?? null,
      });

    expect(state(noRulesSnapshot())).toBe("no-rules");
    expect(state(gatingGapsUnavailableSnapshot())).toBe("unavailable");
    expect(state(coverageGapsSnapshot())).toBe("ready");
  });
});

describe("filterCoverageRows", () => {
  const rows = coverageGapRows();
  const filter = (search: string, ids: string[] = []) =>
    names(filterCoverageRows(rows, { search, selectedFolderIds: new Set(ids) }, labels));

  it("returns every row with no search and no folder", () => {
    expect(filter("")).toHaveLength(rows.length);
    expect(filter("   ")).toHaveLength(rows.length);
  });

  test.each([
    ["by item, trimmed and case-insensitive", "  ROOT ROTATOR ", ["Root rotator"]],
    ["by item with an unresolved name", "item-7", ["item-7"]],
    [
      "by a reachable folder",
      "dev sandbox",
      ["Root rotator", "CRM integration user", "Network appliance admin", "key vault rotator"],
    ],
    ["by a protected folder", "FINANCE", ["Database admin account", "CRM integration user"]],
    [
      "by an unresolved folder label",
      "folder-0b6f",
      ["Directory admin", "Network appliance admin"],
    ],
    ["with no match", "nothing like this", []],
  ])("searches %s", (_name, search, expected) => {
    expect(filter(search).sort()).toEqual([...expected].sort());
  });

  it("matches a selected folder on either side, with any-of semantics", () => {
    expect(filter("", ["folder-production"]).sort()).toEqual(
      ["Root rotator", "Log forwarder", "key vault rotator"].sort(),
    );
    expect(filter("", ["folder-production", "folder-finance"]).sort()).toEqual(
      [
        "Root rotator",
        "Log forwarder",
        "key vault rotator",
        "Database admin account",
        "CRM integration user",
      ].sort(),
    );
    expect(filter("", ["folder-scratchpad"])).toContain("etl service account");
  });

  it("requires both the search and a selected folder", () => {
    expect(filter("rotator", ["folder-production"]).sort()).toEqual(
      ["Root rotator", "key vault rotator"].sort(),
    );
    expect(filter("etl", ["folder-production"])).toEqual([]);
  });
});

describe("buildFolderOptions", () => {
  const options = buildFolderOptions(coverageGapRows(), labels);

  it("lists each folder once", () => {
    const ids = options.map((o) => o.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(9);
  });

  it("puts a folder that is open in any row under reachable only", () => {
    const sections = new Map(options.map((o) => [o.id, o.section]));
    expect(sections.get("folder-legacy")).toBe("reachable");
    expect(sections.get("folder-scratchpad")).toBe("reachable");
  });

  it("puts a folder that is only ever protected under protected", () => {
    const protectedIds = options.filter((o) => o.section === "protected").map((o) => o.id);
    expect(protectedIds.sort()).toEqual(
      [
        "folder-production",
        "folder-warehouse",
        "folder-finance",
        "0b6f8f0e-8d3c-4f5f-9c3e-6a3f2d9a1c11",
      ].sort(),
    );
  });

  it("puts a folder that is protected in one row and open in another under reachable", () => {
    const a: NamedRef = { id: "f1", name: "Shared" };
    const b: NamedRef = { id: "f2", name: "Other" };
    const rows: GatingGapRow[] = [
      { ...coverageGapRows()[0], gatedCollections: [a], ungatedCollections: [b] },
      { ...coverageGapRows()[1], gatedCollections: [b], ungatedCollections: [a] },
    ];

    expect(buildFolderOptions(rows, labels).map((o) => [o.id, o.section])).toEqual([
      ["f2", "reachable"],
      ["f1", "reachable"],
    ]);
  });

  it("sorts by label, ignoring case", () => {
    const sorted = options.map((o) => o.label);
    expect(sorted).toEqual(
      [...sorted].sort((x, y) => x.localeCompare(y, undefined, { sensitivity: "base" })),
    );
    expect(sorted.indexOf("data scratchpad")).toBeLessThan(sorted.indexOf("Data warehouse"));
  });
});

describe("compareCoverageRows", () => {
  const rows = coverageGapRows();
  const asc = (a: GatingGapRow, b: GatingGapRow) => compareCoverageRows(a, b, labels);

  // The comparator is ascending only: bit-table-v2 multiplies its result by -1 for a descending
  // sort (sortRows in libs/components/src/table/v2/table-v2.component.ts), so negating here too
  // would cancel the table's own inversion.
  const sortedBy = (direction: "asc" | "desc") =>
    [...rows].sort((a, b) => asc(a, b) * (direction === "asc" ? 1 : -1));

  it("puts rows protected somewhere first, then the rest, each alphabetical", () => {
    const unprotected: GatingGapRow = { ...rows[0], cipherName: "Aardvark", gatedCollections: [] };
    const sorted = [...rows, unprotected].sort(asc);

    expect(names(sorted)).toEqual([
      "CRM integration user",
      "Database admin account",
      "Directory admin",
      "etl service account",
      "item-7",
      "key vault rotator",
      "Log forwarder",
      "Network appliance admin",
      "Root rotator",
      "Aardvark",
    ]);
    expect(names(sorted).at(-1)).toBe("Aardvark");
  });

  it("sorts descending as the exact inverse of ascending", () => {
    const unprotected: GatingGapRow = { ...rows[0], cipherName: "Aardvark", gatedCollections: [] };
    const all = [...rows, unprotected];
    const up = [...all].sort(asc);
    const down = [...all].sort((a, b) => -asc(a, b));

    expect(names(down)).toEqual(names(up).reverse());
    expect(names(down)[0]).toBe("Aardvark");
  });

  test.each([
    ["asc", "CRM integration user"],
    ["desc", "Root rotator"],
  ] as const)("starts with %s on %s", (direction, first) => {
    expect(labels.item(sortedBy(direction)[0])).toBe(first);
  });

  it("is antisymmetric, so swapping the arguments negates the result", () => {
    for (const a of rows) {
      for (const b of rows) {
        expect(Math.sign(asc(a, b))).toBe(-Math.sign(asc(b, a)) || 0);
      }
    }
  });

  it("keeps the incoming order for rows whose labels compare equal", () => {
    const blank: CoverageLabels = { ...labels, item: () => "" };
    const [a, b, c] = rows;

    expect([c, a, b].sort((x, y) => compareCoverageRows(x, y, blank))).toEqual([c, a, b]);
  });
});

describe("splitFolders", () => {
  const ref = (id: string): NamedRef => ({ id, name: null });

  test.each([
    [[], null, []],
    [[ref("a")], ref("a"), []],
    [[ref("a"), ref("b"), ref("c")], ref("a"), [ref("b"), ref("c")]],
  ])("splits %j", (refs, first, rest) => {
    expect(splitFolders(refs)).toEqual({ first, rest });
  });
});
