import { fillTypeFor } from "./fill-type-table";
import { FieldRole, FieldRoles, FillType, FillTypes, FormCategories, FormCategory } from "./types";

const { Login, AccountCreation, Card, Identity, None } = FillTypes;

const personalRoles: FieldRole[] = [
  "fullName",
  "honorificPrefix",
  "firstName",
  "middleName",
  "lastName",
  "honorificSuffix",
  "organization",
  "streetAddress",
  "addressLine1",
  "addressLine2",
  "addressLine3",
  "addressLevel1",
  "addressLevel2",
  "addressLevel3",
  "addressLevel4",
  "postalCode",
  "country",
  "birthdate",
  "birthdateDay",
  "birthdateMonth",
  "birthdateYear",
];
const phoneRoles: FieldRole[] = [
  "phone",
  "phoneCountryCode",
  "phoneAreaCode",
  "phoneLocal",
  "phoneExtension",
];
const cardRoles: FieldRole[] = [
  "cardholderName",
  "cardNumber",
  "cardExpirationDate",
  "cardExpirationMonth",
  "cardExpirationYear",
  "cardCvv",
  "cardType",
];
const neverFilledRoles: FieldRole[] = [
  "none",
  "consentTerms",
  "consentPrivacy",
  "consentUser",
  "searchTerm",
];

/** The roles that lead to each fill type, per category. Roles left out of a row must be `none`. */
const expected: Record<FormCategory, Partial<Record<FillType, FieldRole[]>>> = {
  "account-login": {
    [Login]: ["username", "email", ...phoneRoles, "password", "oneTimeCode"],
    [AccountCreation]: ["newPassword"],
    [Identity]: personalRoles,
    [Card]: cardRoles,
  },
  "account-recovery": {
    [Login]: ["username", "email", ...phoneRoles, "password", "oneTimeCode"],
    [AccountCreation]: ["newPassword"],
    [Identity]: personalRoles,
    [Card]: cardRoles,
  },
  "account-update": {
    [Login]: ["username", ...phoneRoles, "password", "oneTimeCode"],
    [AccountCreation]: ["newPassword"],
    [Identity]: ["email", ...personalRoles],
    [Card]: cardRoles,
  },
  // A code there confirms an email or a phone, or is a captcha. No saved login holds it.
  "account-creation": {
    [AccountCreation]: ["username", "email", "password", "newPassword"],
    [Identity]: [...phoneRoles, ...personalRoles],
    [Card]: cardRoles,
  },
  // A "nickname" there is the name of the card.
  "payment-card": {
    [Login]: ["password"],
    [AccountCreation]: ["newPassword"],
    [Identity]: ["email", ...phoneRoles, ...personalRoles],
    [Card]: cardRoles,
  },
  address: {
    [Login]: ["password"],
    [AccountCreation]: ["newPassword"],
    [Identity]: ["username", "email", ...phoneRoles, ...personalRoles],
    [Card]: cardRoles,
  },
  identity: {
    [Login]: ["password"],
    [AccountCreation]: ["newPassword"],
    [Identity]: ["username", "email", ...phoneRoles, ...personalRoles],
    [Card]: cardRoles,
  },
  search: { [AccountCreation]: ["newPassword"] },
  signup: {
    [AccountCreation]: ["newPassword"],
    [Identity]: ["email", ...phoneRoles, ...personalRoles],
  },
  other: { [AccountCreation]: ["newPassword"] },
};

function expectedFillType(category: FormCategory, role: FieldRole): FillType {
  const match = Object.entries(expected[category]).find(([, roles]) => roles.includes(role));
  return match ? (match[0] as FillType) : None;
}

describe("fillTypeFor", () => {
  const categories = Object.values(FormCategories);
  const roles = Object.values(FieldRoles);

  it("accounts for every role in the expectations", () => {
    const covered = [
      "username",
      "email",
      "password",
      "newPassword",
      "oneTimeCode",
      ...phoneRoles,
      ...personalRoles,
      ...cardRoles,
      ...neverFilledRoles,
    ];

    expect([...covered].sort()).toEqual([...roles].sort());
  });

  describe.each(categories)("in a form of category %s", (category) => {
    it.each(roles)("maps the role %s", (role) => {
      expect(fillTypeFor(category, role)).toBe(expectedFillType(category, role));
    });
  });
});
