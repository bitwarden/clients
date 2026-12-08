import { TestBed } from "@angular/core/testing";
import * as papa from "papaparse";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { gatingGapRows } from "../testing/governance-fixtures";

import { GovernanceExportService } from "./governance-export.service";

describe("GovernanceExportService", () => {
  let service: GovernanceExportService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: I18nService,
          // Echoes the key and arguments so assertions read as header names and labels.
          useValue: { t: (key: string, ...args: string[]) => [key, ...args].join(" ") },
        },
      ],
    });
    service = TestBed.inject(GovernanceExportService);
  });

  const parse = (csv: string) =>
    papa.parse<Record<string, string>>(csv, { header: true, skipEmptyLines: true }).data;

  describe("bypassing items report", () => {
    it("joins the shared folders and rules of an item into one cell each", () => {
      const [row] = gatingGapRows();
      const csv = service.getBypassingItemsCsv([
        {
          ...row,
          gatedCollections: [
            { id: "a", name: "Production" },
            { id: "b", name: "Staging" },
          ],
          rules: [
            { id: "r1", name: "Production access" },
            { id: "r2", name: "Staging access" },
          ],
        },
      ]);

      expect(parse(csv)).toEqual([
        {
          pamGovernanceColumnItem: "Prod DB",
          pamGovernanceColumnGatedIn: "Production; Staging",
          pamGovernanceColumnUngatedIn: "'=Shared logins",
          pamGovernanceColumnRule: "Production access; Staging access",
        },
      ]);
    });

    it("neutralizes an item name a spreadsheet would read as a formula", () => {
      const [row] = gatingGapRows();
      const csv = service.getBypassingItemsCsv([{ ...row, cipherName: "@SUM(A1)" }]);

      expect(parse(csv)[0].pamGovernanceColumnItem).toBe("'@SUM(A1)");
    });

    it("labels names the viewer cannot resolve with the first group of their ids", () => {
      const rows = parse(service.getBypassingItemsCsv(gatingGapRows()));

      expect(rows[1]).toEqual({
        pamGovernanceColumnItem: "pamGovernanceUnknownItemRef 7a2e9a4b",
        pamGovernanceColumnGatedIn: "pamGovernanceUnknownSharedFolderRef 0b6f8f0e",
        pamGovernanceColumnUngatedIn: "pamGovernanceUnknownSharedFolderRef 9c0d1e2f",
        pamGovernanceColumnRule: "pamGovernanceUnknownRuleRef c8e4a1d2",
      });
    });

    it("names the file with the governance prefix", () => {
      expect(service.getBypassingItemsFileName()).toMatch(
        /^bitwarden_pam_governance_bypassing_items.*\.csv$/,
      );
    });
  });
});
