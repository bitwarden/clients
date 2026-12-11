import { mock } from "jest-mock-extended";

import { TranslationService } from "../../platform/abstractions/translation.service";
import { CipherType } from "../enums";
import { RestrictedCipherType } from "../services/restricted-item-types.service";

import {
  getRestrictedItemTypes,
  restrictedItemTypesForOrganization,
  restrictedItemTypesMessage,
} from "./restricted-item-types.utils";

describe("getRestrictedItemTypes", () => {
  it.each([null, undefined])("defaults %s to [Card]", (data) => {
    expect(getRestrictedItemTypes(data)).toEqual([CipherType.Card]);
  });

  it("reads the restrictedTypes object shape", () => {
    expect(
      getRestrictedItemTypes({ restrictedTypes: [CipherType.Card, CipherType.BankAccount] }),
    ).toEqual([CipherType.Card, CipherType.BankAccount]);
  });

  it("treats an empty restrictedTypes list as nothing restricted", () => {
    expect(getRestrictedItemTypes({ restrictedTypes: [] })).toEqual([]);
  });

  it("drops unknown values and duplicates", () => {
    expect(
      getRestrictedItemTypes({
        restrictedTypes: [CipherType.Card, 99, "3", null, CipherType.Card, CipherType.Passport],
      }),
    ).toEqual([CipherType.Card, CipherType.Passport]);
  });

  it.each([
    ["an empty object", {}],
    ["restrictedTypes that is not an array", { restrictedTypes: 3 }],
    ["a bare array, which the server never stores", [CipherType.Card, CipherType.Identity]],
    ["a string", "card"],
    ["a number", 3],
    ["a boolean", true],
  ])("falls back to [Card] for %s", (_, data) => {
    expect(getRestrictedItemTypes(data)).toEqual([CipherType.Card]);
  });
});

describe("restrictedItemTypesForOrganization", () => {
  const acme = "acme-org-id";
  const beta = "beta-org-id";

  it("returns the types the organization's policy restricts, in cipher type order", () => {
    const restricted: RestrictedCipherType[] = [
      { cipherType: CipherType.Passport, allowViewOrgIds: [beta] },
      { cipherType: CipherType.Card, allowViewOrgIds: [beta] },
    ];

    expect(restrictedItemTypesForOrganization(restricted, acme)).toEqual([
      CipherType.Card,
      CipherType.Passport,
    ]);
  });

  it("leaves out types only another organization restricts", () => {
    const restricted: RestrictedCipherType[] = [
      { cipherType: CipherType.Card, allowViewOrgIds: [acme] },
      { cipherType: CipherType.BankAccount, allowViewOrgIds: [] },
    ];

    expect(restrictedItemTypesForOrganization(restricted, acme)).toEqual([CipherType.BankAccount]);
  });

  it("is empty when no policy restricts anything", () => {
    expect(restrictedItemTypesForOrganization([], acme)).toEqual([]);
  });
});

describe("restrictedItemTypesMessage", () => {
  const names: Record<string, string> = {
    importRestrictedTypeCard: "cards",
    importRestrictedTypeBankAccount: "bank accounts",
    importRestrictedTypeDriversLicense: "licenses",
    importRestrictedTypePassport: "passports",
  };
  let i18nService: ReturnType<typeof mock<TranslationService>>;

  beforeEach(() => {
    i18nService = mock<TranslationService>();
    i18nService.translationLocale = "en";
    i18nService.t.mockImplementation((key: string, org?: unknown, list?: unknown) =>
      key === "importItemTypesNotAllowed"
        ? `${org} doesn’t allow you to import ${list}.`
        : (names[key] ?? key),
    );
  });

  it("matches the ticket's wording for several types", () => {
    expect(
      restrictedItemTypesMessage(i18nService, "importItemTypesNotAllowed", "Acme corporation", [
        CipherType.Card,
        CipherType.BankAccount,
        CipherType.DriversLicense,
        CipherType.Passport,
      ]),
    ).toBe(
      "Acme corporation doesn’t allow you to import cards, bank accounts, licenses, and passports.",
    );
  });

  it("joins two types with 'and'", () => {
    expect(
      restrictedItemTypesMessage(i18nService, "importItemTypesNotAllowed", "Acme", [
        CipherType.Card,
        CipherType.Passport,
      ]),
    ).toBe("Acme doesn’t allow you to import cards and passports.");
  });

  it("names a single type on its own", () => {
    expect(
      restrictedItemTypesMessage(i18nService, "importItemTypesNotAllowed", "Acme", [
        CipherType.Card,
      ]),
    ).toBe("Acme doesn’t allow you to import cards.");
  });
});
