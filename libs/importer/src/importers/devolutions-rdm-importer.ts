import { OrganizationId } from "@bitwarden/common/types/guid";

import { ImportResult } from "../models/import-result";

import { DevolutionsJsonImporter } from "./devolutions-json-importer";
import { DevolutionsXmlImporter } from "./devolutions-xml-importer";
import { Importer } from "./importer";

/**
 * Importer for a Devolutions `.rdm` file, which holds the same RDMExport document as the JSON and
 * XML exports. XML is the default serialization; the content decides which parser reads it.
 */
export class DevolutionsRdmImporter implements Importer {
  constructor(
    private readonly jsonImporter: DevolutionsJsonImporter,
    private readonly xmlImporter: DevolutionsXmlImporter,
  ) {}

  get organizationId(): OrganizationId {
    return this.jsonImporter.organizationId;
  }

  set organizationId(value: OrganizationId) {
    this.jsonImporter.organizationId = value;
    this.xmlImporter.organizationId = value;
  }

  parse(data: string): Promise<ImportResult> {
    // Skip a UTF-8 byte order mark before looking at the first character.
    const content = data.charCodeAt(0) === 0xfeff ? data.slice(1) : data;
    const first = content.trimStart().charAt(0);
    return first === "{" || first === "["
      ? this.jsonImporter.parse(data)
      : this.xmlImporter.parse(data);
  }
}
