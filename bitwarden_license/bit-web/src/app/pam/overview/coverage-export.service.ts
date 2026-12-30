import { Injectable } from "@angular/core";

import { ExportHelper, toSafeCsv } from "@bitwarden/vault-export-core";

import { CoverageGapRow, CoverageLabels } from "./coverage-gaps";

const FILE_NAME_PREFIX = "pam_coverage_gaps";

/**
 * One gap row as a CSV record. Property names are the column headers, so renaming or reordering
 * one changes every downloaded file. Names are written exactly as the table shows them, fallback
 * labels included.
 */
export type CoverageGapExport = {
  item: string;
  /** Shared folders without an enabled access rule, comma-separated. */
  accessibleIn: string;
  /** Shared folders with an enabled access rule, comma-separated. */
  controlledIn: string;
};

/** Builds the CSV in memory from the rows the table is showing. */
@Injectable({ providedIn: "root" })
export class CoverageExportService {
  /** Every cell goes through `toSafeCsv`, so none can run as a spreadsheet formula. */
  getCsv(rows: readonly CoverageGapRow[], labels: CoverageLabels): string {
    return toSafeCsv(rows.map((row) => this.toExport(row, labels)));
  }

  getFileName(): string {
    return ExportHelper.getFileName(FILE_NAME_PREFIX, "csv");
  }

  toExport(row: CoverageGapRow, labels: CoverageLabels): CoverageGapExport {
    return {
      item: labels.item(row),
      accessibleIn: row.ungatedFolders.map(labels.folder).join(", "),
      controlledIn: row.gatedFolders.map(labels.folder).join(", "),
    };
  }
}
