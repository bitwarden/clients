// The RDMExport document is loosely typed JSON (or XML turned into the same shape), so the
// connection payloads are handled as untyped records.
import { CipherType, FieldType, SecureNoteType } from "@bitwarden/common/vault/enums";
import { CardView } from "@bitwarden/common/vault/models/view/card.view";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { SecureNoteView } from "@bitwarden/common/vault/models/view/secure-note.view";

import { ImportResult } from "../models/import-result";

import { BaseImporter } from "./base-importer";

/** ConnectionType ids RDM writes as numbers in JSON (and as names in XML). */
const CONNECTION_TYPE_NAMES: Readonly<Record<string, string>> = {
  "1": "RDPConfigured",
  "5": "WebBrowser",
  "25": "Group",
  "26": "Credential",
  "32": "DataEntry",
  "35": "HostList",
  "92": "Root",
};

/** CredentialType ids RDM writes as numbers in JSON (and as names in XML). */
const CREDENTIAL_TYPE_NAMES: Readonly<Record<string, string>> = {
  "14": "PrivateKey",
  "39": "PasswordList",
};

const OBFUSCATED_MESSAGE =
  "This export has obfuscated values. Export again from Devolutions Password Manager with the “Obfuscate” option turned off.";

/**
 * Shared mapping for the RDMExport document that Devolutions Password Manager and Remote Desktop
 * Manager write as JSON or as XML (the XML subclass converts its DOM into the same shape).
 *
 * Passwords sit in `Safe*` properties and, for credential and web entries, are mirrored in clear
 * in `ClearText*` properties. An export made with "Obfuscate" scrambles the `Safe*` values and
 * drops the mirrors, so a missing mirror is how an obfuscated file is recognised.
 */
export abstract class DevolutionsRdmExportImporter extends BaseImporter {
  protected processConnections(connections: any[], result: ImportResult): boolean {
    if (connections.some((connection) => this.isObfuscated(connection))) {
      result.errorMessage = OBFUSCATED_MESSAGE;
      result.success = false;
      return false;
    }

    for (const connection of connections) {
      if (connection == null || typeof connection !== "object") {
        continue;
      }
      this.processConnection(connection, result);
    }

    if (this.organization) {
      this.moveFoldersToCollections(result);
    }
    result.success = true;
    return true;
  }

  private processConnection(connection: any, result: ImportResult) {
    const type = this.connectionType(connection);
    const name = this.text(connection.Name);

    if (type === "Group" || type === "Root") {
      const group = this.text(connection.Group);
      // A folder's Group is its own full path; a top-level folder has an empty Group.
      let path = name;
      if (group !== "") {
        const alreadyFullPath = group === name || group.endsWith("\\" + name);
        path = alreadyFullPath ? group : `${group}\\${name}`;
      }
      this.processFolder(result, path, false);
      return;
    }

    const entries = this.buildCiphers(connection, type, name);
    if (entries.length === 0) {
      return;
    }
    const folder = this.text(connection.Group);
    for (const cipher of entries) {
      this.processFolder(result, folder);
      this.addCustomFields(cipher, connection);
      this.cleanupCipher(cipher);
      result.ciphers.push(cipher);
    }
  }

  private buildCiphers(connection: any, type: string, name: string): CipherView[] {
    const credentials = connection.Credentials ?? {};
    const description = this.getValueOrDefault(this.text(connection.Description));

    if (type === "Credential" && this.credentialType(credentials) === "PasswordList") {
      return this.asArray(credentials.PasswordList).map((item) => {
        const cipher = this.newLogin(this.listName(name, item.Host), description);
        this.setLogin(cipher, item.UserName, item.SafePassword, item.Host);
        this.processKvp(cipher, "Domain", this.text(item.Domain));
        this.appendNotes(cipher, this.text(item.Description));
        return cipher;
      });
    }

    if (type === "HostList") {
      return this.asArray(connection.HostListDetails?.HostList).map((item) => {
        const cipher = this.newLogin(this.listName(name, item.Host), description);
        this.setLogin(cipher, item.User, item.SafePassword, item.Host);
        this.processKvp(cipher, "Domain", this.text(item.Domain));
        this.appendNotes(cipher, this.text(item.Description));
        return cipher;
      });
    }

    if (type === "DataEntry") {
      return [this.buildDataEntry(connection, name, description)];
    }

    const cipher = this.newLogin(name, description);
    if (type === "WebBrowser") {
      const web = connection.Web ?? {};
      this.setLogin(
        cipher,
        web.UserName,
        this.first(connection.ClearTextPassword, web.SafePassword),
        this.first(connection.WebBrowserUrl, web.Url),
      );
      this.processKvp(cipher, "Domain", this.text(credentials.Domain));
    } else {
      const host = this.first(connection.Host, connection.HostDetails?.Host);
      this.setLogin(
        cipher,
        credentials.UserName,
        this.first(connection.ClearTextPassword, credentials.SafePassword),
        type === "Credential" ? undefined : host,
      );
      this.processKvp(cipher, "Domain", this.text(credentials.Domain));
      if (this.credentialType(credentials) === "PrivateKey") {
        this.processKvp(
          cipher,
          "Private key",
          this.first(connection.ClearTextPrivateKeyData, credentials.SafePrivateKeyData),
          FieldType.Hidden,
        );
      }
    }

    const otp = connection.OTP ?? {};
    cipher.login.totp = this.getValueOrDefault(this.first(otp.Key, otp.SafeKey));
    return [cipher];
  }

  private buildDataEntry(connection: any, name: string, description: string): CipherView {
    const data = connection.DataEntry ?? {};

    if (!this.isNullOrWhitespace(this.text(data.CreditCardNumber))) {
      const cipher = new CipherView();
      cipher.name = this.getValueOrDefault(name, "--");
      cipher.notes = description;
      cipher.fields = [];
      cipher.type = CipherType.Card;
      cipher.card = new CardView();
      cipher.card.number = this.text(data.CreditCardNumber);
      cipher.card.code = this.getValueOrDefault(this.text(data.CreditCardSecureCode));
      cipher.card.cardholderName = this.getValueOrDefault(this.text(data.CreditCardOwner));
      cipher.card.expMonth = this.getValueOrDefault(this.text(data.CreditCardExpirationMonth));
      cipher.card.expYear = this.getValueOrDefault(this.text(data.CreditCardExpirationYear));
      cipher.card.brand = CardView.getCardBrandByPatterns(cipher.card.number);
      return cipher;
    }

    const note = this.first(data.ClearTextSecureNote, data.EncryptedSecureNote);
    if (note !== "") {
      const cipher = this.newLogin(name, "");
      cipher.type = CipherType.SecureNote;
      cipher.secureNote = new SecureNoteView();
      cipher.secureNote.type = SecureNoteType.Generic;
      cipher.notes = note;
      this.appendNotes(cipher, description);
      return cipher;
    }

    const cipher = this.newLogin(name, description);
    this.setLogin(
      cipher,
      data.WebUserName,
      this.first(data.WebPassword, data.SafeWebPassword),
      this.first(data.Url, connection.WebBrowserUrl),
    );
    this.convertToNoteIfNeeded(cipher);
    return cipher;
  }

  private newLogin(name: string, notes: string): CipherView {
    const cipher = this.initLoginCipher();
    cipher.name = this.getValueOrDefault(name, "--");
    cipher.notes = this.getValueOrDefault(notes);
    return cipher;
  }

  private setLogin(cipher: CipherView, username: any, password: any, uri: any) {
    cipher.login.username = this.getValueOrDefault(this.text(username));
    cipher.login.password = this.getValueOrDefault(this.text(password));
    cipher.login.uris = this.makeUriArray(this.text(uri));
  }

  private appendNotes(cipher: CipherView, extra: string) {
    if (this.isNullOrWhitespace(extra)) {
      return;
    }
    cipher.notes = this.isNullOrWhitespace(cipher.notes) ? extra : `${cipher.notes}\n${extra}`;
  }

  private addCustomFields(cipher: CipherView, connection: any) {
    const meta = connection.MetaInformation ?? {};
    this.processKvp(cipher, "Tags", this.text(meta.Keywords));
    this.processKvp(cipher, "Expiration", this.text(meta.Expiration));
    for (let index = 1; index <= 5; index++) {
      const title = this.text(meta[`CustomField${index}Title`]);
      const hidden = this.text(meta[`CustomField${index}Hidden`]).toLowerCase() === "true";
      const value = hidden
        ? this.text(meta[`SafeCustomField${index}ValueSensitive`])
        : this.text(meta[`CustomField${index}Value`]);
      this.processKvp(cipher, title, value, hidden ? FieldType.Hidden : FieldType.Text);
    }
  }

  /** Plain exports mirror every credential password, web password, TOTP key and secure note in
   *  clear; an obfuscated export keeps only the scrambled `Safe*` value. */
  private isObfuscated(connection: any): boolean {
    if (connection == null || typeof connection !== "object") {
      return false;
    }
    const type = this.connectionType(connection);
    const credentials = connection.Credentials ?? {};
    const hasMirror = (mirror: any) => this.text(mirror) !== "";

    if (
      type === "Credential" &&
      this.credentialType(credentials) !== "PasswordList" &&
      this.text(credentials.SafePassword) !== "" &&
      !hasMirror(connection.ClearTextPassword)
    ) {
      return true;
    }
    if (
      type === "WebBrowser" &&
      this.text(connection.Web?.SafePassword) !== "" &&
      !hasMirror(connection.ClearTextPassword)
    ) {
      return true;
    }
    if (this.text(connection.OTP?.SafeKey) !== "" && !hasMirror(connection.OTP?.Key)) {
      return true;
    }
    return (
      type === "DataEntry" &&
      this.text(connection.DataEntry?.EncryptedSecureNote) !== "" &&
      !hasMirror(connection.DataEntry?.ClearTextSecureNote)
    );
  }

  private connectionType(connection: any): string {
    const raw = this.text(connection.ConnectionType);
    return CONNECTION_TYPE_NAMES[raw] ?? raw;
  }

  private credentialType(credentials: any): string {
    const raw = this.text(credentials.CredentialType);
    return CREDENTIAL_TYPE_NAMES[raw] ?? raw;
  }

  private listName(name: string, host: any): string {
    const hostName = this.text(host);
    return hostName === "" ? name : `${name} - ${hostName}`;
  }

  /** The XML form turns a one-item list into a bare object. */
  private asArray(value: any): any[] {
    if (value == null) {
      return [];
    }
    return Array.isArray(value) ? value : [value];
  }

  private first(...values: any[]): string {
    for (const value of values) {
      const text = this.text(value);
      if (text !== "") {
        return text;
      }
    }
    return "";
  }

  protected text(value: any): string {
    return value == null || typeof value === "object" ? "" : String(value);
  }
}
