import {
  CoverageGapRow,
  CoverageLabels,
  compareCoverageRows,
  coverageFolderOptions,
  matchesCoverageFilters,
  shortId,
} from "./coverage-gaps";

const labels: CoverageLabels = {
  item: (row) => row.cipherName ?? `Unknown item (${shortId(row.cipherId)})`,
  folder: (folder) => folder.name ?? `Unknown shared folder (${shortId(folder.id)})`,
};

const row = (overrides: Partial<CoverageGapRow>): CoverageGapRow => ({
  cipherId: "c-1",
  cipherName: "Item",
  cipher: null,
  ungatedFolders: [],
  gatedFolders: [],
  canEdit: false,
  ...overrides,
});

describe("shortId", () => {
  it("keeps the first group of a GUID", () => {
    expect(shortId("2f0fc7bc-cb00-439e-a08c-b50500beeb0d")).toBe("2f0fc7bc");
  });
});

describe("matchesCoverageFilters", () => {
  const prod = row({
    cipherName: "Prod DB",
    ungatedFolders: [{ id: "f-shared", name: "Shared logins" }],
    gatedFolders: [{ id: "f-prod", name: "Production" }],
  });

  it("passes every row with no filters", () => {
    expect(matchesCoverageFilters(prod, {}, labels)).toBe(true);
    expect(matchesCoverageFilters(prod, { search: "  ", folders: [] }, labels)).toBe(true);
  });

  it("matches the search against the item and both folder lists, trimmed and case-insensitive", () => {
    expect(matchesCoverageFilters(prod, { search: " PROD db " }, labels)).toBe(true);
    expect(matchesCoverageFilters(prod, { search: "shared" }, labels)).toBe(true);
    expect(matchesCoverageFilters(prod, { search: "production" }, labels)).toBe(true);
    expect(matchesCoverageFilters(prod, { search: "staging" }, labels)).toBe(false);
  });

  it("matches the search against fallback labels", () => {
    const unknown = row({ cipherId: "7a2e9a4b-5c3d", cipherName: null });

    expect(matchesCoverageFilters(unknown, { search: "7a2e9a4b" }, labels)).toBe(true);
  });

  it("keeps a row in any picked folder, governed or not", () => {
    expect(matchesCoverageFilters(prod, { folders: ["f-shared"] }, labels)).toBe(true);
    expect(matchesCoverageFilters(prod, { folders: ["f-prod"] }, labels)).toBe(true);
    expect(matchesCoverageFilters(prod, { folders: ["f-other", "f-prod"] }, labels)).toBe(true);
    expect(matchesCoverageFilters(prod, { folders: ["f-other"] }, labels)).toBe(false);
  });

  it("requires both the search and the folders to match", () => {
    expect(matchesCoverageFilters(prod, { search: "prod", folders: ["f-other"] }, labels)).toBe(
      false,
    );
  });
});

describe("compareCoverageRows", () => {
  it("sorts alphabetically by item label, ignoring case", () => {
    const rows = [
      row({ cipherName: "beta" }),
      row({ cipherName: "Alpha" }),
      row({ cipherId: "0a1b-x", cipherName: null }),
    ];

    expect(
      rows.sort((a, b) => compareCoverageRows(a, b, labels)).map((r) => labels.item(r)),
    ).toEqual(["Alpha", "beta", "Unknown item (0a1b)"]);
  });
});

describe("coverageFolderOptions", () => {
  it("lists each folder once across both columns, alphabetically", () => {
    const rows = [
      row({
        ungatedFolders: [{ id: "f-2", name: "Ops" }],
        gatedFolders: [{ id: "f-1", name: "Production" }],
      }),
      row({
        ungatedFolders: [
          { id: "f-2", name: "Ops" },
          { id: "f-9", name: null },
        ],
        gatedFolders: [{ id: "f-3", name: "Infrastructure" }],
      }),
    ];

    expect(coverageFolderOptions(rows, labels)).toEqual([
      { id: "f-3", label: "Infrastructure" },
      { id: "f-2", label: "Ops" },
      { id: "f-1", label: "Production" },
      { id: "f-9", label: "Unknown shared folder (f)" },
    ]);
  });
});
