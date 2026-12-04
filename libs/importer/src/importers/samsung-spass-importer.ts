import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { CipherType } from "@bitwarden/common/vault/enums";
import { CardView } from "@bitwarden/common/vault/models/view/card.view";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { IdentityView } from "@bitwarden/common/vault/models/view/identity.view";

import { ImportRecordError, ImportRecordErrorReason } from "../models";
import { ImportResult } from "../models/import-result";

import { BaseImporter } from "./base-importer";
import { Importer } from "./importer";

const CryptoConfig = {
  SaltBytes: 20,
  IvBytes: 16,
  IterationCount: 70000,
  KeyLength: 32,
  BlockSize: 128,
};

interface SamsungSpassLogin {
  _id: string | undefined;
  origin_url: string | undefined;
  action_url: string | undefined;
  username_element: string | undefined;
  username_value: string | undefined;
  id_tz_enc: string | undefined;
  password_element: string | undefined;
  password_value: string | undefined;
  pw_tz_enc: string | undefined;
  host_url: string | undefined;
  ssl_valid: string | undefined;
  preferred: string | undefined;
  blacklisted_by_user: string | undefined;
  use_additional_auth: string | undefined;
  cm_api_support: string | undefined;
  created_time: string | undefined;
  modified_time: string | undefined;
  title: string | undefined;
  favicon: string | undefined;
  source_type: string | undefined;
  app_name: string | undefined;
  package_name: string | undefined;
  package_signature: string | undefined;
  reserved_1: string | undefined;
  reserved_2: string | undefined;
  reserved_3: string | undefined;
  reserved_4: string | undefined;
  reserved_5: string | undefined;
  reserved_6: string | undefined;
  reserved_7: string | undefined;
  reserved_8: string | undefined;
  credential_memo: string | undefined;
  otp: string | undefined;
  root_id: string | undefined;
  parent_id: string | undefined;
}

interface SamsungSpassCard {
  reserved_5: string | undefined;
  name_on_card: string | undefined;
  card_number: string | undefined;
  card_number_encrypted: string | undefined;
  expiration_month: string | undefined;
  expiration_year: string | undefined;
  card_security_code: string | undefined;
  security_code: string | undefined;
}

interface SamsungSpassIdentity {
  name: string | undefined;
  street_address: string | undefined;
  full_name: string | undefined;
  city: string | undefined;
  state: string | undefined;
  zip_code: string | undefined;
  postal_code: string | undefined;
  country_code: string | undefined;
  phone_number: string | undefined;
  email: string | undefined;
}

interface SamsungSpassNote {
  note_title: string | undefined;
  note_detail: string | undefined;
}

interface OtpSamsung {
  secret: string | undefined;
  name: string | undefined;
  issuer: string | undefined;
  digits: string | undefined;
  period: string | undefined;
  algo: string | undefined;
}

const TABLE_MARKERS = [
  "note_title",
  "origin_url",
  "name_on_card",
  "card_number_encrypted",
  "street_address",
  "full_name",
];

function base64FieldDecode(data: string, fieldName: string): string {
  // '&&&NULL&&&': Samsung null marker

  if (!data || data.trim() === "&&&NULL&&&") {
    return "";
  }
  if (fieldName === "favicon") {
    return data;
  }
  const bytes = base64ToBytes(data);

  const decoded = new TextDecoder().decode(bytes);

  if (decoded === "&&&NULL&&&") {
    return "";
  }
  return decoded;
}

function base64ToBytes(data: string): Uint8Array {
  return Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
}
export class SamsungSpassImporter extends BaseImporter implements Importer {
  constructor(
    private readonly password: string,
    readonly logService: LogService,
  ) {
    super(logService);
  }

  async parse(data: string): Promise<ImportResult> {
    const result = new ImportResult();
    result.success = false;

    let decrypted: string[];
    try {
      decrypted = (await this.decrypt(data)).split(this.newLineRegex);
    } catch (error) {
      return error;
    }

    // Skip until a start table marker is found
    let startIndex = 0;
    while (!TABLE_MARKERS.some((marker) => decrypted[startIndex].includes(marker))) {
      startIndex++;
    }
    decrypted = decrypted.slice(startIndex);

    const table: string[] = [];
    for (const line of decrypted) {
      const lineTrimed = line.trim();
      if (lineTrimed === "next_table") {
        if (table.length > 0) {
          this.handlePartTable(table.splice(0, table.length), result);
        }
      } else {
        table.push(line);
      }
    }
    if (table.length > 0) {
      this.handlePartTable(table, result);
    }
    result.success = true;

    return result;
  }

  private handlePartTable(parts: string[], result: ImportResult) {
    const csv = this.parseCsv(parts.join("\n"), true, { transform: base64FieldDecode });
    const type = this.identifyPartType(parts[0]);
    switch (type) {
      case CipherType.Login:
        this.parseLogin(csv, result);
        break;
      case CipherType.Card:
        this.parseCard(csv, result);
        break;
      case CipherType.Identity:
        this.parseIdentity(csv, result);
        break;
      case CipherType.SecureNote:
        this.parseNotes(csv, result);
        break;
      default:
        // Nothing to do for unknown part types
        break;
    }
  }

  private identifyPartType(line: string): CipherType | undefined {
    if (/origin_url/.exec(line)) {
      return CipherType.Login;
    }
    if (/name_on_card|card_number_encrypted/.exec(line)) {
      return CipherType.Card;
    }
    if (/street_address|full_name/.exec(line)) {
      return CipherType.Identity;
    }
    if (/note_title/.exec(line)) {
      return CipherType.SecureNote;
    }
  }

  private parseLogin(logins: SamsungSpassLogin[], result: ImportResult) {
    for (const login of logins) {
      const loginView = this.initLoginCipher();

      try {
        loginView.name = this.nameFromUrl(this.getField(login, ["title", "origin_url"]).trim());
        loginView.notes = this.getField(login, ["credential_memo"]);
        loginView.login.username = this.getField(login, ["username_value"]).trim();
        loginView.login.password = this.getField(login, ["password_value"]).trim();
        loginView.login.uris = this.makeUriArray(this.getField(login, ["origin_url"]));
        loginView.login.totp = this.parseTotp(this.getField(login, ["otp"]));

        const createdTime = this.getField(login, ["created_time"]);
        if (createdTime !== "") {
          loginView.creationDate = new Date(Number(createdTime));
        }

        const modifiedTime = this.getField(login, ["modified_time"]);
        if (modifiedTime !== "") {
          loginView.revisionDate = new Date(Number(modifiedTime));
        }

        this.cleanupCipher(loginView);
        result.ciphers.push(loginView);
      } catch (error) {
        result.errors.push(new ImportRecordError(error, ImportRecordErrorReason.Error));
      }
    }
  }

  private parseCard(cards: SamsungSpassCard[], result: ImportResult) {
    for (const card of cards) {
      const cardView = new CipherView();
      cardView.favorite = false;
      cardView.notes = "";
      cardView.fields = [];
      cardView.card = new CardView();
      cardView.type = CipherType.Card;

      try {
        const month = this.getField(card, ["expiration_month"]).trim();
        const year = this.getField(card, ["expiration_year"]).trim();
        if (!this.setCardExpiration(cardView, `${month}/${year}`)) {
          result.errors.push(
            new ImportRecordError("Invalid card expiration date", ImportRecordErrorReason.Error),
          );
          continue;
        }
        const number = this.getField(card, ["card_number", "card_number_encrypted"]).replaceAll(
          /[\s-]/g,
          "",
        );
        cardView.card.number = number;
        cardView.name = this.getField(card, ["reserved_5"]).trim();
        cardView.card.cardholderName = this.getField(card, ["name_on_card"]).trim();
        cardView.card.code = this.getField(card, ["card_security_code", "security_code"]).trim();

        this.cleanupCipher(cardView);
        result.ciphers.push(cardView);
      } catch (error) {
        result.errors.push(new ImportRecordError(error, ImportRecordErrorReason.Error));
      }
    }
  }

  private parseIdentity(identities: SamsungSpassIdentity[], result: ImportResult) {
    for (const identity of identities) {
      const identityView = new CipherView();
      identityView.favorite = false;
      identityView.notes = "";
      identityView.fields = [];
      identityView.identity = new IdentityView();
      identityView.type = CipherType.Identity;

      try {
        const name = this.getField(identity, ["full_name", "name"]).trim();
        identityView.name = name;
        identityView.identity.firstName = name;
        identityView.identity.address1 = this.getField(identity, ["street_address"]).trim();
        identityView.identity.city = this.getField(identity, ["city"]).trim();
        identityView.identity.state = this.getField(identity, ["state"]).trim();
        identityView.identity.postalCode = this.getField(identity, [
          "zip_code",
          "postal_code",
        ]).trim();
        identityView.identity.country = this.getField(identity, ["country_code"]).trim();
        identityView.identity.phone = this.getField(identity, ["phone_number"]).trim();
        identityView.identity.email = this.getField(identity, ["email"]).trim();

        this.cleanupCipher(identityView);
        result.ciphers.push(identityView);
      } catch (error) {
        result.errors.push(new ImportRecordError(error, ImportRecordErrorReason.Error));
      }
    }
  }

  private parseNotes(notes: SamsungSpassNote[], result: ImportResult) {
    for (const note of notes) {
      const noteView = this.initLoginCipher();
      this.convertToNoteIfNeeded(noteView);

      try {
        noteView.name = this.getField(note, ["note_title"]).trim();
        noteView.notes = this.getField(note, ["note_detail"]);

        this.cleanupCipher(noteView);
        result.ciphers.push(noteView);
      } catch (error) {
        result.errors.push(new ImportRecordError(error, ImportRecordErrorReason.Error));
      }
    }
  }

  private parseTotp(otp: string): string | null {
    if (otp === undefined || otp === null || otp === "") {
      return null;
    }

    let otpData: OtpSamsung;
    try {
      otpData = JSON.parse(otp);
    } catch (error) {
      this.logService.warning("Failed to parse OTP JSON", error);
      return null;
    }
    const secret = otpData.secret?.replace(/\s+/g, "").toUpperCase() ?? "";
    if (secret === "") {
      return null;
    }

    const label = (otpData.name || otpData.issuer || "Samsung Pass").trim();
    const totpUrl = new URL("otpauth://totp/");
    totpUrl.pathname = label;

    const params = totpUrl.searchParams;
    params.append("secret", secret);
    if (otpData.issuer) {
      params.append("issuer", otpData.issuer);
    }
    const digits = otpData.digits?.toString() ?? "6";
    const period = otpData.period?.toString() ?? "30";
    params.append("algorithm", otpData.algo ?? "SHA1");
    params.append("digits", /^\d+$/.exec(digits) ? digits : "6");
    params.append("period", /^\d+$/.exec(period) ? period : "30");

    return totpUrl.toString();
  }

  private getField<T extends Record<keyof T, string | undefined>>(
    fields: T,
    keys: (keyof T)[],
  ): string {
    let content: string | null = null;
    for (const key of keys) {
      content = this.getValueOrDefault(fields[key], content);
      if (content !== null) {
        return content;
      }
    }
    return "";
  }

  private async decrypt(encodedData: string): Promise<string> {
    const encryptedData = base64ToBytes(encodedData);
    const salt = encryptedData.slice(0, CryptoConfig.SaltBytes);
    const iv = encryptedData.slice(
      CryptoConfig.SaltBytes,
      CryptoConfig.SaltBytes + CryptoConfig.IvBytes,
    );
    const ciphertext = encryptedData.slice(CryptoConfig.SaltBytes + CryptoConfig.IvBytes);

    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey(
      "raw",
      enc.encode(this.password),
      {
        name: "PBKDF2",
      },
      false,
      ["deriveBits", "deriveKey"],
    );
    try {
      const decryptKey = await crypto.subtle.deriveKey(
        {
          name: "PBKDF2",
          salt,
          iterations: CryptoConfig.IterationCount,
          hash: "SHA-256",
        },
        key,
        {
          name: "AES-CBC",
          length: CryptoConfig.KeyLength * 8,
        },
        false,
        ["decrypt"],
      );

      const decryptedBuffer = await crypto.subtle.decrypt(
        {
          name: "AES-CBC",
          iv,
        },
        decryptKey,
        ciphertext,
      );

      const dec = new TextDecoder();
      return dec.decode(decryptedBuffer);
    } catch (error) {
      this.logService.error("Failed to decrypt data", error);

      const result = new ImportResult();
      result.errorMessage = "Failed to decrypt data";
      result.success = false;
      throw result;
    }
  }
}
