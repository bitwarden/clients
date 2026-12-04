import { mock } from "jest-mock-extended";

import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { CipherType } from "@bitwarden/common/vault/enums";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";

import { ImportResult } from "../models/import-result";

import { DevolutionsCsvImporter } from "./devolutions-csv-importer";
import { DevolutionsJsonImporter } from "./devolutions-json-importer";
import { DevolutionsRdmImporter } from "./devolutions-rdm-importer";
import { DevolutionsXmlImporter } from "./devolutions-xml-importer";
import {
  devolutionsCsvTestData,
  devolutionsJsonEncryptedTestData,
  devolutionsJsonObfuscatedTestData,
  devolutionsJsonPlainTestData,
  devolutionsXmlEncryptedTestData,
  devolutionsXmlObfuscatedTestData,
  devolutionsXmlPlainTestData,
} from "./spec-data/devolutions/devolutions-testdata";

const byName = (result: ImportResult, name: string): CipherView =>
  result.ciphers.find((cipher) => cipher.name === name);
const field = (cipher: CipherView, name: string): string | undefined =>
  cipher.fields.find((f) => f.name === name)?.value;

/** What the JSON and the XML export of the same test vault must both produce. */
function expectFullVault(result: ImportResult) {
  expect(result.success).toBe(true);

  const corp = byName(result, "Corp admin");
  expect(corp.type).toBe(CipherType.Login);
  expect(corp.login.username).toBe("admin");
  expect(corp.login.password).toBe("s3cret-Pa55!");
  expect(corp.login.totp).toBe("JBSWY3DPEHPK3PXP");
  expect(corp.notes).toBe("Admin account");
  expect(field(corp, "Domain")).toBe("CORP");
  expect(field(corp, "Tags")).toBe("admin;prod");
  expect(field(corp, "Ticket")).toBe("INC-42");
  expect(field(corp, "Token")).toBe("hidden-value");

  const site = byName(result, "Example site");
  expect(site.login.username).toBe("bob@example.com");
  expect(site.login.password).toBe("w3b-P@ss");
  expect(site.login.uris[0].uri).toBe("https://example.com/login");
  expect(site.login.totp).toBe("GEZDGNBVGY3TQOJQ");

  const note = byName(result, "Secret note");
  expect(note.type).toBe(CipherType.SecureNote);
  expect(note.notes).toContain("Line two");

  const card = byName(result, "Visa card");
  expect(card.type).toBe(CipherType.Card);
  expect(card.card.number).toBe("4111111111111111");
  expect(card.card.code).toBe("123");
  expect(card.card.cardholderName).toBe("Test User");
  expect(card.card.expMonth).toBe("12");
  expect(card.card.expYear).toBe("2030");

  // One login per password list item and per host list item.
  expect(byName(result, "Service accounts - db1").login.password).toBe("pl-pass-1");
  expect(byName(result, "Service accounts - db2").login.username).toBe("svc");
  expect(byName(result, "Jump hosts - 10.0.0.5").login.password).toBe("hl-pass-1");
  expect(byName(result, "Jump hosts - 10.0.0.6").login.username).toBe("ops");

  const special = byName(result, 'Unicode, "special" ; chars');
  expect(special.login.username).toBe("üser,name");
  expect(special.login.password).toBe('p"a,ss;wörd\nnewline');
  expect(special.notes).toBe("Café, 日本語\nsecond line");

  expect(byName(result, "No password").login.username).toBe("nopass");
  expect(byName(result, "RDP server").login.uris[0].uri).toContain("rdp.corp.local");
  expect(byName(result, "SSH key").login.username).toBe("git");

  // Folders are slash-separated and their ancestors exist; a folder entry makes no cipher.
  expect(result.folders.map((folder) => folder.name)).toEqual(
    expect.arrayContaining(["Servers", "Servers/Prod"]),
  );
  expect(byName(result, "Servers")).toBeUndefined();
  const folderOf = (cipherName: string) => {
    const index = result.ciphers.findIndex((cipher) => cipher.name === cipherName);
    const relationship = result.folderRelationships.find(([cipherIndex]) => cipherIndex === index);
    return relationship == null ? null : result.folders[relationship[1]].name;
  };
  expect(folderOf("Corp admin")).toBe("Servers/Prod");
  expect(folderOf("RDP server")).toBe("Servers");
  expect(folderOf("Example site")).toBeNull();
}

describe("Devolutions CSV importer", () => {
  let importer: DevolutionsCsvImporter;

  beforeEach(() => {
    importer = new DevolutionsCsvImporter(mock<LogService>());
  });

  it("imports credentials, websites, password lists and host lists", async () => {
    const result = await importer.parse(devolutionsCsvTestData);
    expect(result.success).toBe(true);

    const corp = byName(result, "Corp admin");
    expect(corp.login.username).toBe("admin");
    expect(corp.login.password).toBe("s3cret-Pa55!");
    expect(field(corp, "Domain")).toBe("CORP");

    const site = byName(result, "Example site");
    expect(site.login.password).toBe("w3b-P@ss");
    expect(site.login.uris[0].uri).toBe("https://example.com/login");

    expect(byName(result, "Service accounts - db1").login.password).toBe("pl-pass-1");
    expect(byName(result, "Service accounts - db2").login.password).toBe("pl-pass-2");
    expect(byName(result, "Jump hosts - 10.0.0.6").notes).toBe("second");

    const special = byName(result, 'Unicode, "special" ; chars');
    expect(special.login.username).toBe("üser,name");
    expect(special.login.password).toBe('p"a,ss;wörd\nnewline');
  });

  it("splits the folder path on ' > '", async () => {
    const result = await importer.parse(devolutionsCsvTestData);
    expect(result.folders.map((folder) => folder.name)).toEqual(
      expect.arrayContaining(["Servers", "Servers/Prod"]),
    );
  });

  it("fails on an empty file", async () => {
    const result = await importer.parse("");
    expect(result.success).toBe(false);
  });

  it("explains a header-only CSV", async () => {
    const result = await importer.parse("ConnectionType,Name,Folder");
    expect(result.success).toBe(false);
    expect(result.errorMessage).toContain("no entries");
  });

  it("imports a Remote Desktop Manager CSV with Group, Description and OTPSecret columns", async () => {
    const result = await importer.parse(
      [
        "ConnectionType,Name,Group,Description,Keywords,OTPSecret,CredentialUserName,CredentialPassword,URL",
        "Group,Servers,Servers,,,,,,",
        "Credential,Corp admin,Servers\\Prod,Admin account,tag1,otpauth://totp/x?secret=ABC,admin,s3cret,",
      ].join("\r\n"),
    );
    expect(result.success).toBe(true);
    expect(result.ciphers).toHaveLength(1);
    const corp = result.ciphers[0];
    expect(corp.login.totp).toBe("otpauth://totp/x?secret=ABC");
    expect(corp.notes).toBe("Admin account");
    expect(field(corp, "Tags")).toBe("tag1");
    expect(result.folders.map((folder) => folder.name)).toContain("Servers/Prod");
  });
});

describe("Devolutions JSON importer", () => {
  let importer: DevolutionsJsonImporter;

  beforeEach(() => {
    importer = new DevolutionsJsonImporter(mock<LogService>());
  });

  it("imports every entry kind from a plain export", async () => {
    expectFullVault(await importer.parse(devolutionsJsonPlainTestData));
  });

  it("asks for a new export when values are obfuscated", async () => {
    const result = await importer.parse(devolutionsJsonObfuscatedTestData);
    expect(result.success).toBe(false);
    expect(result.errorMessage).toContain("Obfuscate");
    expect(result.ciphers).toHaveLength(0);
  });

  it("rejects an export protected with a password", async () => {
    const result = await importer.parse(devolutionsJsonEncryptedTestData);
    expect(result.success).toBe(false);
    expect(result.errorMessage).toContain("password");
  });

  it("rejects JSON that is not a Devolutions export", async () => {
    const result = await importer.parse('{"foo": 1}');
    expect(result.success).toBe(false);
  });

  it("imports an empty vault", async () => {
    const result = await importer.parse('{"Version":2,"Connections":[]}');
    expect(result.success).toBe(true);
    expect(result.ciphers).toHaveLength(0);
  });
});

describe("Devolutions XML importer", () => {
  let importer: DevolutionsXmlImporter;

  beforeEach(() => {
    importer = new DevolutionsXmlImporter(mock<LogService>());
  });

  it("imports every entry kind from a plain export", async () => {
    expectFullVault(await importer.parse(devolutionsXmlPlainTestData));
  });

  it("asks for a new export when values are obfuscated", async () => {
    const result = await importer.parse(devolutionsXmlObfuscatedTestData);
    expect(result.success).toBe(false);
    expect(result.errorMessage).toContain("Obfuscate");
  });

  it("rejects an export protected with a password", async () => {
    const result = await importer.parse(devolutionsXmlEncryptedTestData);
    expect(result.success).toBe(false);
    expect(result.errorMessage).toContain("password");
  });

  it("rejects an XML nested too deeply instead of overflowing the stack", async () => {
    const depth = 5000;
    const nested = "<a>".repeat(depth) + "x" + "</a>".repeat(depth);
    const result = await importer.parse(
      `<RDMExport><Connections><Connection>${nested}</Connection></Connections></RDMExport>`,
    );
    expect(result.success).toBe(false);
  });

  it("rejects XML that is not a Devolutions export", async () => {
    const result = await importer.parse("<Other></Other>");
    expect(result.success).toBe(false);
  });
});

describe("Devolutions RDM importer", () => {
  let importer: DevolutionsRdmImporter;

  beforeEach(() => {
    importer = new DevolutionsRdmImporter(
      new DevolutionsJsonImporter(mock<LogService>()),
      new DevolutionsXmlImporter(mock<LogService>()),
    );
  });

  it("reads the XML serialization", async () => {
    expectFullVault(await importer.parse(devolutionsXmlPlainTestData));
  });

  it("reads the JSON serialization", async () => {
    expectFullVault(await importer.parse(devolutionsJsonPlainTestData));
  });
});
