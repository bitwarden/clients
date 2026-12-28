import {
  AutoFillConstants,
  CreditCardAutoFillConstants,
  IdentityAutoFillConstants,
} from "../services/autofill-constants";

import { FieldRole } from "./types";

export type RoleVocabulary = {
  /**
   * Words and phrases that name the role, compared as whole words. Case, camel case and
   * punctuation make no difference, and a phrase also matches when written as one word.
   *
   * Several roles may share a word, such as "name". The other evidence then decides.
   */
  words: readonly string[];
  /**
   * The subset of `words` to look for inside longer words as well, for languages that join words
   * ("Privatadresse"). Leave out a word that is part of an unrelated one ("ort" in "import") and
   * list the joined words in `words` instead.
   */
  insideWords?: readonly string[];
};

/** The words that name each role: those of the existing heuristics, plus additions. */
export const Vocabulary: Record<FieldRole, RoleVocabulary> = {
  // Fields that want nothing. These need words of their own, because their labels often hold a
  // word of a role we fill: "What was the name of your first pet?"
  none: {
    words: [
      ...AutoFillConstants.FieldIgnoreList,
      ...AutoFillConstants.RecoveryCodeFieldNames,
      "hint",
      "password hint",
      "recovery code",
      "backup code",
      // Security questions
      "security question",
      "security answer",
      "secret question",
      "secret answer",
      "answer",
      "maiden name",
      "mother's maiden name",
      "first pet",
      "name of your first pet",
      "pet's name",
      "first car",
      "first school",
      "name of your first school",
      "elementary school",
      "childhood",
      "favorite",
      "favourite",
      "sicherheitsfrage",
      // Captcha
      "recaptcha",
      "hcaptcha",
      "not a robot",
      "characters you see",
      "characters shown",
      // Coupon codes
      "coupon",
      "coupon code",
      "promo",
      "promo code",
      "promotion code",
      "promotional code",
      "discount",
      "discount code",
      "voucher",
      "voucher code",
      "gift card",
      "gift card number",
      "gift card code",
      "referral code",
      "gutschein",
      "gutscheincode",
      // Comments
      "comment",
      "comments",
      "message",
      "your message",
      "feedback",
      "notes",
      "order notes",
      "subject",
      "how can we help",
      "kommentar",
      "nachricht",
      "betreff",
      // Other
      "quantity",
      "amount",
      "website",
    ],
    insideWords: ["gutschein"],
  },

  username: {
    words: [
      // This list also holds the email words, which belong to the email role.
      ...AutoFillConstants.UnambiguousUsernameFieldNames.filter(
        (word) => !AutoFillConstants.EmailFieldNames.includes(word),
      ),
      ...AutoFillConstants.AmbiguousUsernameFieldNames,
      ...IdentityAutoFillConstants.UserNameFieldNames,
      "new user",
      "neuer benutzer",
      "user",
      "login name",
      "member id",
      "account name",
      "nickname",
      "benutzer",
    ],
    insideWords: ["benutzername"],
  },
  password: {
    words: [
      ...AutoFillConstants.PasswordFieldNameTokens,
      ...AutoFillConstants.UpdatePasswordFieldKeywords,
      "pass",
      "pwd",
      "passphrase",
      "old password",
      "existing password",
      "passwort",
      "kennwort",
      "aktuelles passwort",
      "altes passwort",
    ],
    insideWords: ["passwort", "kennwort"],
  },
  newPassword: {
    words: [
      "new password",
      "new-password",
      "create password",
      "create a password",
      "create account password",
      "create user password",
      "choose a password",
      "confirm password",
      "confirm new password",
      "confirm your password",
      "confirm account password",
      "confirm user password",
      "password confirmation",
      "repeat password",
      "retype password",
      "re-enter password",
      "verify password",
      "pwdcheck",
      "neues passwort",
      "neues kennwort",
      "passwort bestätigen",
      "passwort wiederholen",
    ],
  },
  oneTimeCode: {
    words: [
      ...AutoFillConstants.TotpFieldNames,
      ...AutoFillConstants.AmbiguousTotpFieldNames,
      "one-time code",
      "one-time password",
      "authentication code",
      "authenticator code",
      "two-factor code",
      "two-step code",
      "6-digit code",
      "bestätigungscode",
    ],
  },

  fullName: {
    words: [
      ...IdentityAutoFillConstants.FullNameFieldNames,
      "first and last name",
      "contact name",
      "vollständiger name",
      "vor- und nachname",
    ],
  },
  honorificPrefix: {
    words: [...IdentityAutoFillConstants.TitleFieldNames, "salutation"],
    insideWords: ["anrede"],
  },
  firstName: {
    words: [...IdentityAutoFillConstants.FirstnameFieldNames, "forename"],
    insideWords: ["vorname"],
  },
  middleName: {
    words: [...IdentityAutoFillConstants.MiddlenameFieldNames, "zweiter vorname"],
  },
  lastName: {
    words: IdentityAutoFillConstants.LastnameFieldNames,
    insideWords: ["nachname", "familienname"],
  },
  honorificSuffix: {
    words: ["honorific-suffix", "suffix", "name suffix"],
  },

  email: {
    words: [
      ...AutoFillConstants.EmailFieldNames,
      ...AutoFillConstants.NewEmailFieldKeywords,
      ...IdentityAutoFillConstants.EmailFieldNames,
      "new e-mail",
      "mail",
      "email id",
      "recovery email",
      "backup email",
    ],
  },
  phone: {
    words: [
      ...IdentityAutoFillConstants.PhoneFieldNames,
      "mobile number",
      "cell",
      "cell phone",
      "contact number",
      "recovery phone",
      "backup phone",
      "mobilnummer",
      "handynummer",
    ],
    insideWords: ["telefon"],
  },
  phoneCountryCode: {
    words: [
      "phone country code",
      "tel country code",
      "calling code",
      "country calling code",
      "dial code",
      "dialing code",
      "ländervorwahl",
    ],
  },
  phoneAreaCode: {
    words: ["area code", "phone area code", "tel area code", "vorwahl"],
  },
  phoneLocal: {
    words: ["tel local", "phone local", "local number", "local phone number"],
  },
  phoneExtension: {
    words: ["extension", "ext", "phone extension", "phone ext", "tel extension", "durchwahl"],
  },
  organization: {
    words: [
      ...IdentityAutoFillConstants.CompanyFieldNames,
      "organisation",
      "organisation name",
      "business name",
      "employer",
      "firmenname",
      "unternehmen",
    ],
  },

  // "Address" on its own means the first line, as in the existing heuristics.
  streetAddress: {
    words: ["full address", "complete address", "vollständige adresse"],
  },
  addressLine1: {
    words: [
      ...IdentityAutoFillConstants.AddressFieldNames,
      ...IdentityAutoFillConstants.Address1FieldNames,
      "mailing address",
      "billing address",
      "shipping address",
      "straße",
    ],
    insideWords: ["strasse", "straße", "adresse"],
  },
  addressLine2: {
    words: [
      ...IdentityAutoFillConstants.Address2FieldNames,
      "apt",
      "apartment",
      "suite",
      "unit number",
      "adresszusatz",
    ],
  },
  addressLine3: {
    words: IdentityAutoFillConstants.Address3FieldNames,
  },
  addressLevel1: {
    words: [...IdentityAutoFillConstants.StateFieldNames, "region", "state/province"],
    insideWords: ["bundesland"],
  },
  addressLevel2: {
    words: [...IdentityAutoFillConstants.CityFieldNames, "locality", "suburb"],
    insideWords: ["stadt", "wohnort"],
  },
  addressLevel3: {
    words: ["address-level-3", "district", "stadtteil"],
  },
  addressLevel4: {
    words: ["address-level-4", "neighborhood", "neighbourhood"],
  },
  postalCode: {
    words: [...IdentityAutoFillConstants.PostalCodeFieldNames, "zip/postal code"],
    insideWords: ["postleitzahl"],
  },
  country: {
    words: [
      ...IdentityAutoFillConstants.CountryFieldNames,
      "country/region",
      "lieferland",
      "rechnungsland",
      "wohnsitzland",
    ],
  },

  birthdate: {
    words: ["birthdate", "birth date", "date of birth", "dob", "birthday", "bday", "geburtsdatum"],
  },
  birthdateDay: {
    words: ["birth day", "day of birth", "bday-day", "dob day", "geburtstag"],
  },
  birthdateMonth: {
    words: ["birth month", "month of birth", "bday-month", "dob month", "geburtsmonat"],
  },
  birthdateYear: {
    words: ["birth year", "year of birth", "bday-year", "dob year", "geburtsjahr"],
  },

  cardholderName: {
    words: [
      ...CreditCardAutoFillConstants.CardHolderFieldNames,
      ...CreditCardAutoFillConstants.CardHolderFieldNameValues,
      "name on card",
      "name on the card",
      "karteninhaber",
    ],
  },
  cardNumber: {
    words: [
      ...CreditCardAutoFillConstants.CardNumberFieldNames,
      "credit card number",
      "debit card number",
      "kartennummer",
      "kreditkartennummer",
    ],
  },
  cardExpirationDate: {
    words: [
      ...CreditCardAutoFillConstants.CardExpiryFieldNames,
      "exp date",
      "expiry date",
      "expires",
      "valid until",
      "valid thru",
      "mm/yy",
      "gültig bis",
      "ablaufdatum",
    ],
  },
  cardExpirationMonth: {
    words: CreditCardAutoFillConstants.ExpiryMonthFieldNames,
  },
  cardExpirationYear: {
    words: CreditCardAutoFillConstants.ExpiryYearFieldNames,
  },
  cardCvv: {
    words: [
      ...CreditCardAutoFillConstants.CVVFieldNames,
      "card verification",
      "card security code",
      "kartenprüfnummer",
      "prüfnummer",
    ],
  },
  cardType: {
    words: [...CreditCardAutoFillConstants.CardBrandFieldNames, "kartentyp"],
  },

  consentTerms: {
    words: ["terms", "terms of service", "terms of use", "terms and conditions", "agb"],
  },
  consentPrivacy: {
    words: ["privacy", "privacy policy", "privacy notice", "datenschutz"],
  },
  consentUser: {
    words: ["consent", "marketing consent", "i agree", "einwilligung"],
  },

  searchTerm: {
    words: [
      ...AutoFillConstants.SearchFieldNames,
      "q",
      "keywords",
      "search term",
      "suche",
      "suchbegriff",
    ],
  },
};
