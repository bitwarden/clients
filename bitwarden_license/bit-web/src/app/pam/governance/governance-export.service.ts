import { Injectable, inject } from "@angular/core";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { ExportHelper, toSafeCsv } from "@bitwarden/vault-export-core";

import type { GatingGapRow, NamedRef } from "./governance";
import { shortId } from "./governance-labels";

const BYPASSING_ITEMS_PREFIX = "pam_governance_bypassing_items";

/**
 * Builds the Access coverage CSV in memory from the data already on screen. Names are decrypted
 * locally and never sent or logged. Every field is quoted and formulas are escaped by `toSafeCsv`.
 */
@Injectable({ providedIn: "root" })
export class GovernanceExportService {
  private readonly i18nService = inject(I18nService);

  /** The rows of the items-that-bypass-a-rule report, in the order and under the filters shown. */
  getBypassingItemsCsv(rows: readonly GatingGapRow[]): string {
    const t = (key: string) => this.i18nService.t(key);
    const columns = {
      item: t("pamGovernanceColumnItem"),
      protectedIn: t("pamGovernanceColumnGatedIn"),
      notProtectedIn: t("pamGovernanceColumnUngatedIn"),
      rule: t("pamGovernanceColumnRule"),
    };
    return toSafeCsv(
      rows.map((row) => ({
        [columns.item]:
          row.cipherName ??
          this.i18nService.t("pamGovernanceUnknownItemRef", shortId(row.cipherId)),
        [columns.protectedIn]: row.gatedCollections
          .map((ref) => this.collectionLabel(ref))
          .join("; "),
        [columns.notProtectedIn]: row.ungatedCollections
          .map((ref) => this.collectionLabel(ref))
          .join("; "),
        [columns.rule]: row.rules.map((ref) => this.ruleLabel(ref)).join("; "),
      })),
      // Fixed column order, whichever keys a row happens to carry.
      { columns: Object.values(columns) },
    );
  }

  getBypassingItemsFileName(): string {
    return ExportHelper.getFileName(BYPASSING_ITEMS_PREFIX, "csv");
  }

  /** Names the viewer cannot resolve export as the same stable label the page shows. */
  private collectionLabel(ref: NamedRef): string {
    return ref.name ?? this.i18nService.t("pamGovernanceUnknownSharedFolderRef", shortId(ref.id));
  }

  private ruleLabel(ref: NamedRef): string {
    return ref.name ?? this.i18nService.t("pamGovernanceUnknownRuleRef", shortId(ref.id));
  }
}
