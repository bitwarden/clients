// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { Injectable } from "@angular/core";
import * as papa from "papaparse";

import { EventView } from "@bitwarden/common/dirt/event-logs";
import { ExportHelper } from "@bitwarden/vault-export-core";

import { EventExport } from "./event.export";

@Injectable({
  providedIn: "root",
})
export class EventExportService {
  /**
   * @param itemNames Item names keyed by cipher id. Events without a resolved name leave the
   * item name column empty.
   */
  async getEventExport(
    events: EventView[],
    itemNames: ReadonlyMap<string, string> = new Map(),
  ): Promise<string> {
    // Item and member names are user-controlled, so escape values a spreadsheet would run as formulas.
    return papa.unparse(
      events.map((e) => new EventExport(e, itemNames.get(e.cipherId))),
      { escapeFormulae: true },
    );
  }

  getFileName(prefix: string = null, extension = "csv"): string {
    return ExportHelper.getFileName(prefix ?? "", extension);
  }
}
