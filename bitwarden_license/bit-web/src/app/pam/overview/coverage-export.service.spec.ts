import { CoverageExportService } from "./coverage-export.service";
import { CoverageGapRow, CoverageLabels, shortId } from "./coverage-gaps";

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

describe("CoverageExportService", () => {
  const service = new CoverageExportService();

  it("writes one record per row with the item and both folder columns", () => {
    const csv = service.getCsv(
      [
        row({
          cipherName: "Prod DB",
          ungatedFolders: [
            { id: "f-1", name: "Ops" },
            { id: "f-2", name: "Contractors" },
          ],
          gatedFolders: [{ id: "f-3", name: "Production" }],
        }),
      ],
      labels,
    );

    expect(csv.split("\r\n")).toEqual([
      '"item","accessibleIn","controlledIn"',
      '"Prod DB","Ops, Contractors","Production"',
    ]);
  });

  it("writes the fallback labels the table shows for names it cannot resolve", () => {
    const record = service.toExport(
      row({
        cipherId: "7a2e9a4b-0000-4000-8000-000000000001",
        cipherName: null,
        ungatedFolders: [{ id: "0b6f8f0e-0000-4000-8000-000000000002", name: null }],
      }),
      labels,
    );

    expect(record).toEqual({
      item: "Unknown item (7a2e9a4b)",
      accessibleIn: "Unknown shared folder (0b6f8f0e)",
      controlledIn: "",
    });
  });

  it.each(["=", "+", "-", "@"])("stops a cell starting with %s from running as a formula", (c) => {
    const csv = service.getCsv(
      [
        row({
          cipherName: `${c}HYPERLINK("x")`,
          ungatedFolders: [{ id: "f-1", name: `${c}1+1` }],
          gatedFolders: [{ id: "f-2", name: `${c}cmd` }],
        }),
      ],
      labels,
    );

    const [, record] = csv.split("\r\n");
    expect(record).toBe(`"'${c}HYPERLINK(""x"")","'${c}1+1","'${c}cmd"`);
  });

  it("names the file for the Coverage gaps", () => {
    expect(service.getFileName()).toMatch(/^bitwarden_pam_coverage_gaps_export_.+\.csv$/);
  });
});
