import type { GatingGapRow, GovernanceSnapshot, NamedRef } from "./governance";

/**
 * Pure logic behind the coverage view of the bypassing-items report: summary figures, the view
 * state, filtering, sorting and the folder options. No Angular and no name resolver, so the rules
 * are unit-testable without a TestBed. Names arrive through {@link CoverageLabels}.
 *
 * Product rule: a metric that is not computed over the whole organization is `null`, and `null`
 * means the UI hides it. Nothing here substitutes a zero, a dash or a partial figure.
 */

/** Turns an item or a shared folder reference into the text the viewer sees. */
export type CoverageLabels = {
  item: (row: GatingGapRow) => string;
  folder: (ref: NamedRef) => string;
};

export type CoverageStat = { covered: number; total: number; percent: number };

/** `null` when there is nothing to cover, so no percentage is made up from an empty total. */
export function coverageStat(covered: number, total: number): CoverageStat | null {
  if (total <= 0) {
    return null;
  }
  return { covered, total, percent: Math.round((covered / total) * 100) };
}

export type CoverageSummary = {
  gaps: number | null;
  /** Distinct shared folders the gap items are accessible in; `null` while the list is unavailable. */
  gapFolders: number | null;
  folders: CoverageStat | null;
  items: CoverageStat | null;
};

export function buildCoverageSummary(snapshot: GovernanceSnapshot): CoverageSummary {
  const { collections, items } = snapshot.coverage;
  return {
    gaps: snapshot.gatingGaps?.count ?? null,
    gapFolders: countGapFolders(snapshot.gatingGaps?.rows ?? null),
    folders: collections == null ? null : coverageStat(collections.governed, collections.total),
    items: items == null ? null : coverageStat(items.governed, items.total),
  };
}

function countGapFolders(rows: GatingGapRow[] | null): number | null {
  if (rows == null) {
    return null;
  }
  const folderIds = new Set<string>();
  for (const row of rows) {
    for (const ref of row.ungatedCollections) {
      folderIds.add(ref.id);
    }
  }
  return folderIds.size;
}

export type CoverageViewState =
  "ready" | "error" | "no-rules" | "no-gaps" | "no-search" | "no-filter" | "unavailable";

export function deriveCoverageState(input: {
  rows: GatingGapRow[] | null;
  filteredCount: number;
  search: string;
  selectedFolderIds: ReadonlySet<string>;
  rulesTotal: number | null;
  /** The read failed, as opposed to the list being withheld. Keeps the toolbar and header. */
  failed?: boolean;
}): CoverageViewState {
  const { rows, filteredCount, search, selectedFolderIds, rulesTotal, failed } = input;
  if (failed === true && rows == null) {
    return "error";
  }
  if (rows == null) {
    return "unavailable";
  }
  if (rulesTotal === 0) {
    return "no-rules";
  }
  const searching = search.trim() !== "";
  const filtering = selectedFolderIds.size > 0;
  if (rows.length === 0 && !searching && !filtering) {
    return "no-gaps";
  }
  if (filteredCount === 0) {
    return filtering ? "no-filter" : "no-search";
  }
  return "ready";
}

/**
 * Rows whose item or any shared folder label contains the search text (trimmed, case-insensitive)
 * and, when folders are selected, that sit in at least one selected folder, protected or not.
 */
export function filterCoverageRows(
  rows: GatingGapRow[],
  filters: { search: string; selectedFolderIds: ReadonlySet<string> },
  labels: CoverageLabels,
): GatingGapRow[] {
  const text = filters.search.trim().toLowerCase();
  return rows.filter((row) => {
    const folders = [...row.ungatedCollections, ...row.gatedCollections];
    const folderMatch =
      filters.selectedFolderIds.size === 0 ||
      folders.some((ref) => filters.selectedFolderIds.has(ref.id));
    const textMatch =
      text === "" ||
      [labels.item(row), ...folders.map((ref) => labels.folder(ref))].some((label) =>
        label.toLowerCase().includes(text),
      );
    return folderMatch && textMatch;
  });
}

export type FolderOption = { id: string; label: string; section: "reachable" | "protected" };

/**
 * Distinct shared folders across the rows. A folder left open in any row is `reachable`; one that
 * is only ever protected is `protected`. A folder never appears in both sections.
 */
export function buildFolderOptions(
  rows: GatingGapRow[],
  labels: Pick<CoverageLabels, "folder">,
): FolderOption[] {
  const sections = new Map<string, { ref: NamedRef; section: FolderOption["section"] }>();
  for (const row of rows) {
    for (const ref of row.ungatedCollections) {
      sections.set(ref.id, { ref, section: "reachable" });
    }
    for (const ref of row.gatedCollections) {
      if (!sections.has(ref.id)) {
        sections.set(ref.id, { ref, section: "protected" });
      }
    }
  }
  return [...sections.entries()]
    .map(([id, { ref, section }]) => ({ id, label: labels.folder(ref), section }))
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: "base" }));
}

/**
 * Ascending comparator: rows protected in at least one shared folder come first, then the rest,
 * and each group is alphabetical by item label.
 *
 * `bit-table-v2` multiplies a column's `sortFn` result by -1 for a descending sort (see
 * `sortRows` in libs/components/src/table/v2/table-v2.component.ts), so this function must stay
 * ascending only and must not negate itself. The table's negation inverts both the grouping and
 * the alphabetical order, which is exactly the inverse of this comparator. Rows whose labels
 * compare equal return 0, so the table's stable sort keeps their incoming order.
 */
export function compareCoverageRows(
  a: GatingGapRow,
  b: GatingGapRow,
  labels: Pick<CoverageLabels, "item">,
): number {
  const aProtected = a.gatedCollections.length > 0;
  const bProtected = b.gatedCollections.length > 0;
  if (aProtected !== bProtected) {
    return aProtected ? -1 : 1;
  }
  return labels.item(a).localeCompare(labels.item(b), undefined, { sensitivity: "base" });
}

/** The first folder shows as a chip and the rest sit behind a "+N" popover. */
export function splitFolders(refs: NamedRef[]): { first: NamedRef | null; rest: NamedRef[] } {
  return { first: refs[0] ?? null, rest: refs.slice(1) };
}
