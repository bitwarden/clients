import { FieldRole, FillType, FillTypes, FormCategory } from "./types";

/** Roles that lead to the same fill type in every category. */
type RoleGroup =
  | "username"
  | "email"
  | "phone"
  | "password"
  | "newPassword"
  | "oneTimeCode"
  | "personal"
  | "card"
  | "neverFilled";

const groupOfRole: Record<FieldRole, RoleGroup> = {
  none: "neverFilled",

  username: "username",
  password: "password",
  newPassword: "newPassword",
  oneTimeCode: "oneTimeCode",

  fullName: "personal",
  honorificPrefix: "personal",
  firstName: "personal",
  middleName: "personal",
  lastName: "personal",
  honorificSuffix: "personal",

  email: "email",
  phone: "phone",
  phoneCountryCode: "phone",
  phoneAreaCode: "phone",
  phoneLocal: "phone",
  phoneExtension: "phone",
  organization: "personal",

  streetAddress: "personal",
  addressLine1: "personal",
  addressLine2: "personal",
  addressLine3: "personal",
  addressLevel1: "personal",
  addressLevel2: "personal",
  addressLevel3: "personal",
  addressLevel4: "personal",
  postalCode: "personal",
  country: "personal",

  birthdate: "personal",
  birthdateDay: "personal",
  birthdateMonth: "personal",
  birthdateYear: "personal",

  cardholderName: "card",
  cardNumber: "card",
  cardExpirationDate: "card",
  cardExpirationMonth: "card",
  cardExpirationYear: "card",
  cardCvv: "card",
  cardType: "card",

  consentTerms: "neverFilled",
  consentPrivacy: "neverFilled",
  consentUser: "neverFilled",

  searchTerm: "neverFilled",
};

const { Login, AccountCreation, Card, Identity, None } = FillTypes;

/** A form that asks a returning user to identify themselves. */
const signInRow: Record<RoleGroup, FillType> = {
  username: Login,
  email: Login,
  phone: Login,
  password: Login,
  newPassword: AccountCreation,
  oneTimeCode: Login,
  personal: Identity,
  card: Card,
  neverFilled: None,
};

/**
 * A form that asks for personal details. An email there is a contact detail, not a login, and a
 * code is a captcha or confirms the email or phone. No saved login holds it.
 */
const personalDetailsRow: Record<RoleGroup, FillType> = {
  ...signInRow,
  username: Identity,
  email: Identity,
  phone: Identity,
  oneTimeCode: None,
};

/** A form that wants nothing we hold. Only a new password still gets an offer to generate one. */
const nothingToFillRow: Record<RoleGroup, FillType> = {
  username: None,
  email: None,
  phone: None,
  password: None,
  newPassword: AccountCreation,
  oneTimeCode: None,
  personal: None,
  card: None,
  neverFilled: None,
};

const fillTypeTable: Record<FormCategory, Record<RoleGroup, FillType>> = {
  "account-login": signInRow,
  "account-recovery": signInRow,
  // The email on a change form is the new address, which the saved login does not hold.
  "account-update": { ...signInRow, email: Identity },
  "account-creation": {
    ...signInRow,
    username: AccountCreation,
    email: AccountCreation,
    phone: Identity,
    password: AccountCreation,
    oneTimeCode: None,
  },
  // A "nickname" there is the name of the card, not of a person.
  "payment-card": { ...personalDetailsRow, username: None },
  address: personalDetailsRow,
  identity: personalDetailsRow,
  search: nothingToFillRow,
  signup: { ...nothingToFillRow, email: Identity, phone: Identity, personal: Identity },
  other: nothingToFillRow,
};

/** The kind of vault item to offer on a field with this role, in a form of this category. */
export function fillTypeFor(category: FormCategory, role: FieldRole): FillType {
  return fillTypeTable[category][groupOfRole[role]];
}
