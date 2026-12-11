import { ImportResult } from "../models/import-result";

import { DevolutionsRdmExportImporter } from "./devolutions-rdm-export-importer";
import { Importer } from "./importer";

/** Real exports nest a handful of levels; this only stops a crafted file from overflowing the stack. */
const MAX_XML_DEPTH = 50;

/**
 * Importer for the XML export (RDMExport) of Devolutions Password Manager and Remote Desktop
 * Manager: `<RDMExport><Connections><Connection>...`. The XML is turned into the same shape as
 * the JSON export, where a repeated element becomes a list.
 */
export class DevolutionsXmlImporter extends DevolutionsRdmExportImporter implements Importer {
  parse(data: string): Promise<ImportResult> {
    const result = new ImportResult();
    const doc = this.parseXml(data);
    if (doc == null) {
      result.errorMessage = looksEncrypted(data)
        ? "This export is protected with a password and cannot be imported. Export again without an export password."
        : "Unable to parse XML file.";
      result.success = false;
      return Promise.resolve(result);
    }

    const root = doc.documentElement;
    const connectionsNode =
      root?.nodeName === "RDMExport" ? this.querySelectorDirectChild(root, "Connections") : null;
    if (connectionsNode == null) {
      result.errorMessage = "Missing `Connections` node.";
      result.success = false;
      return Promise.resolve(result);
    }

    let connections: unknown[];
    try {
      connections = Array.from(connectionsNode.children)
        .filter((node) => node.nodeName === "Connection")
        .map((node) => this.toObject(node, 0));
    } catch {
      result.errorMessage = "The XML is nested too deeply.";
      result.success = false;
      return Promise.resolve(result);
    }

    this.processConnections(connections, result);
    return Promise.resolve(result);
  }

  /** An element without child elements is its text; repeated sibling names become a list. */
  private toObject(element: Element, depth: number): any {
    if (depth > MAX_XML_DEPTH) {
      throw new Error("The XML is nested too deeply.");
    }
    if (element.children.length === 0) {
      return element.textContent ?? "";
    }
    const target: Record<string, any> = {};
    for (const child of Array.from(element.children)) {
      const value = this.toObject(child, depth + 1);
      if (!(child.nodeName in target)) {
        target[child.nodeName] = value;
      } else if (Array.isArray(target[child.nodeName])) {
        target[child.nodeName].push(value);
      } else {
        target[child.nodeName] = [target[child.nodeName], value];
      }
    }
    return target;
  }
}

/** A password-protected export is one long base64 string. */
function looksEncrypted(data: string): boolean {
  const trimmed = data.trim();
  return trimmed.length > 40 && /^[A-Za-z0-9+/=\r\n]+$/.test(trimmed);
}
