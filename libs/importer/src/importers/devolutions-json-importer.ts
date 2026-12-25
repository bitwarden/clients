import { ImportResult } from "../models/import-result";

import { DevolutionsRdmExportImporter } from "./devolutions-rdm-export-importer";
import { Importer } from "./importer";

/**
 * Importer for the JSON export (RDMExport v2) of Devolutions Password Manager and Remote Desktop
 * Manager: `{ "Version": 2, "Connections": [ ... ] }`. A file protected with an export password
 * is base64 text rather than JSON and is rejected with a message.
 */
export class DevolutionsJsonImporter extends DevolutionsRdmExportImporter implements Importer {
  parse(data: string): Promise<ImportResult> {
    const result = new ImportResult();
    let document: any;
    try {
      document = JSON.parse(data.charCodeAt(0) === 0xfeff ? data.slice(1) : data);
    } catch {
      result.errorMessage = looksEncrypted(data)
        ? "This export is protected with a password and cannot be imported. Export again without an export password."
        : "Unable to parse JSON file.";
      result.success = false;
      return Promise.resolve(result);
    }

    // A vault export can be a list of documents; a single document is the usual case.
    const documents: any[] = Array.isArray(document) ? document : [document];
    const connections: any[] = [];
    for (const item of documents) {
      const list = item?.RDMExport?.Connections ?? item?.Connections;
      if (!Array.isArray(list)) {
        result.errorMessage = "Missing `Connections` list.";
        result.success = false;
        return Promise.resolve(result);
      }
      connections.push(...list);
    }

    this.processConnections(connections, result);
    return Promise.resolve(result);
  }
}

/** A password-protected export is one long base64 string. */
function looksEncrypted(data: string): boolean {
  const trimmed = data.trim();
  return trimmed.length > 40 && /^[A-Za-z0-9+/=\r\n]+$/.test(trimmed);
}
