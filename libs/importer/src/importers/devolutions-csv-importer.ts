import { ImportResult } from "../models/import-result";

import { BaseImporter } from "./base-importer";
import { Importer } from "./importer";

/** ConnectionType labels (or numeric ids) that are folders, not credentials. */
const FOLDER_TYPES: ReadonlySet<string> = new Set(["group", "folder", "root", "25"]);

/**
 * Importer for the CSV export of Devolutions Password Manager (and Remote Desktop Manager).
 *
 * Password Manager writes `ConnectionType,Name,Folder` followed by the columns of the entry kinds
 * it exports: `CredentialUserName`, `CredentialDomain`, `CredentialPassword` and `URL` for
 * credential and website entries, and `Host`, `UserName`, `Domain`, `Password`, `Description` for
 * password lists and host lists, which add one row per item. The folder path is separated by
 * " > ". Remote Desktop Manager names the folder column `Group` and adds `Description`,
 * `Keywords`, `Expiration` and `OTPSecret`; those are read when present.
 */
export class DevolutionsCsvImporter extends BaseImporter implements Importer {
  parse(data: string): Promise<ImportResult> {
    const result = new ImportResult();
    // The export is written with a UTF-8 byte order mark.
    const rows = this.parseCsv(data.charCodeAt(0) === 0xfeff ? data.slice(1) : data, true);
    if (rows == null) {
      if (data.includes("ConnectionType")) {
        result.errorMessage =
          "This CSV has no entries. Password Manager only writes credential, website, password list and host list entries to CSV; export as JSON to include other entry types.";
      }
      result.success = false;
      return Promise.resolve(result);
    }

    rows.forEach((row) => {
      if (this.isNullOrWhitespace(row.Name)) {
        return;
      }
      const entryType = (row.ConnectionType ?? "").trim();
      const folder = this.folderPath(this.firstFilled(row.Folder, row.Group));
      if (FOLDER_TYPES.has(entryType.toLowerCase())) {
        this.processFolder(result, folder, false);
        return;
      }
      this.processFolder(result, folder);

      // Password list and host list rows carry the item's host and credentials in generic columns.
      const isListRow =
        !this.isNullOrWhitespace(row.Host) && !this.isNullOrWhitespace(row.Password);
      const hostColumn = this.getValueOrDefault(row.Host);

      const cipher = this.initLoginCipher();
      cipher.name = this.getValueOrDefault(row.Name, "--");
      if (!this.isNullOrWhitespace(row.Host) && !this.isNullOrWhitespace(row.UserName)) {
        cipher.name = `${cipher.name} - ${row.Host}`;
      }
      cipher.notes = this.getValueOrDefault(row.Description);
      cipher.login.username = this.getValueOrDefault(
        this.firstFilled(row.CredentialUserName, row.UserName),
      );
      cipher.login.password = this.getValueOrDefault(
        this.firstFilled(row.CredentialPassword, row.Password),
      );
      cipher.login.totp = this.getValueOrDefault(row.OTPSecret);

      const url = [row.URL, row.WebUrl, hostColumn].find(
        (value) => !this.isNullOrWhitespace(value),
      );
      cipher.login.uris = this.makeUriArray(url ?? "");

      this.processKvp(cipher, "Domain", this.firstFilled(row.CredentialDomain, row.Domain));
      this.processKvp(cipher, "Tags", row.Keywords);
      this.processKvp(cipher, "Expiration", row.Expiration);
      if (isListRow) {
        this.processKvp(cipher, "Entry type", entryType);
      }

      this.convertToNoteIfNeeded(cipher);
      this.cleanupCipher(cipher);
      result.ciphers.push(cipher);
    });

    if (this.organization) {
      this.moveFoldersToCollections(result);
    }

    result.success = true;
    return Promise.resolve(result);
  }

  /** The first non-empty value: a row has every column, and the ones of other entry kinds are empty. */
  private firstFilled(...values: (string | undefined)[]): string {
    return values.find((value) => !this.isNullOrWhitespace(value)) ?? "";
  }

  /** Password Manager joins folder names with " > "; folders are slash-separated here. */
  private folderPath(folder: string): string {
    if (this.isNullOrWhitespace(folder)) {
      return "";
    }
    return folder
      .split(" > ")
      .map((part) => part.trim())
      .join("/");
  }
}
