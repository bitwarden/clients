import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";

/**
 * Pure logic behind the Coverage gaps table: the row shape, search, the shared folder filter,
 * sorting and the filter's options. No Angular and no i18n, so it is unit-testable without a
 * TestBed; display text arrives through {@link CoverageLabels}.
 */

/** A shared folder on a row. `name` is `null` when the viewer has no copy of the folder to read. */
export type CoverageFolder = { id: string; name: string | null };

/** One coverage gap with the names the viewer could resolve. */
export type CoverageGapRow = {
  cipherId: string;
  /** `null` when the viewer has no copy of the item, or it could not be decrypted. */
  cipherName: string | null;
  /** The viewer's copy of the item, for its icon. */
  cipher: CipherView | null;
  /** Shared folders no enabled rule governs: the item is accessible there without a request. */
  ungatedFolders: CoverageFolder[];
  /** Shared folders an enabled rule governs. */
  gatedFolders: CoverageFolder[];
  /** Whether the viewer may open the item's edit dialog. */
  canEdit: boolean;
};

/** Turns an item or a shared folder into the text the viewer sees, fallbacks included. */
export type CoverageLabels = {
  item: (row: CoverageGapRow) => string;
  folder: (folder: CoverageFolder) => string;
};

/** The table's filter values: the adopted search box and the shared folder menu. */
export type CoverageFilters = { search?: string; folders?: string[] };

/** The first group of a GUID: enough to tell two unnamed rows apart, and stable across loads. */
export function shortId(id: string): string {
  return id.split("-")[0];
}

/**
 * Whether a row passes the search (trimmed, case-insensitive, against the item and every shared
 * folder label) and, when folders are picked, sits in at least one of them, governed or not.
 */
export function matchesCoverageFilters(
  row: CoverageGapRow,
  filters: CoverageFilters,
  labels: CoverageLabels,
): boolean {
  const folders = [...row.ungatedFolders, ...row.gatedFolders];
  const picked = filters.folders ?? [];
  if (picked.length > 0 && !folders.some((folder) => picked.includes(folder.id))) {
    return false;
  }
  const text = (filters.search ?? "").trim().toLowerCase();
  if (text === "") {
    return true;
  }
  return [labels.item(row), ...folders.map(labels.folder)].some((label) =>
    label.toLowerCase().includes(text),
  );
}

/** Ascending, alphabetical by item label. The table negates it for a descending sort. */
export function compareCoverageRows(
  a: CoverageGapRow,
  b: CoverageGapRow,
  labels: Pick<CoverageLabels, "item">,
): number {
  return labels.item(a).localeCompare(labels.item(b), undefined, { sensitivity: "base" });
}

/** Every shared folder across the rows, once each, alphabetical by label. */
export function coverageFolderOptions(
  rows: CoverageGapRow[],
  labels: Pick<CoverageLabels, "folder">,
): { id: string; label: string }[] {
  const folders = new Map<string, CoverageFolder>();
  for (const row of rows) {
    for (const folder of [...row.ungatedFolders, ...row.gatedFolders]) {
      folders.set(folder.id, folder);
    }
  }
  return [...folders.values()]
    .map((folder) => ({ id: folder.id, label: labels.folder(folder) }))
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: "base" }));
}
