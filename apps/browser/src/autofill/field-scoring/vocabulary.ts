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
   * The subset of `words` to look for inside longer words as well: for languages that join words
   * ("Privatadresse"), and for attributes written as one word ("loginpassword"). Leave out a word
   * that is part of an unrelated one ("ort" in "import") and list the joined words in `words`
   * instead.
   */
  insideWords?: readonly string[];
};

const createAccountWords: readonly string[] = [
  "create an account",
  "create your account",
  "create a new account",
  "new account",
  "konto erstellen",
];

/** Words of an address or a heading for a new account. "Registration" may be the one for an event. */
export const AccountRegistrationWords: readonly string[] = [
  ...createAccountWords,
  "create account",
  "create user",
  "account registration",
];

/**
 * Words that ask for a new account. A form that resets a password asks for a "new password", so that
 * is not among them.
 */
export const NewAccountWords: readonly string[] = [
  "create password",
  "create a password",
  "create your password",
  "create account password",
  "create user password",
  "choose a password",
  "choose your password",
  "passwort erstellen",
  ...createAccountWords,
];

/** Words that make an address the one of a sign-up. "Create" and "join" may be about anything. */
export const SignUpAddressWords: RoleVocabulary = {
  words: ["register", "sign up", "registration", "registrieren", "registrierung"],
  insideWords: ["register", "signup"],
};

/**
 * Words for the password that is valid now. They tell a form that changes a password from one that
 * asks for a new account's password twice.
 */
export const CurrentPasswordWords: readonly string[] = [
  "current password",
  "old password",
  "existing password",
  "aktuelles passwort",
  "altes passwort",
];

/** Words that offer help to somebody without a password. Beside a field, they are not its label. */
export const ForgottenPasswordWords: readonly string[] = [
  "forgot",
  "forgot password",
  "forgot your password",
  "lost password",
  "passwort vergessen",
];

/** Words for a password that is typed a second time to rule out a mistake. */
export const ConfirmPasswordWords: readonly string[] = [
  "confirm password",
  "confirm new password",
  "confirm your password",
  "confirm account password",
  "confirm user password",
  "password confirm",
  "password confirmation",
  "repeat password",
  "retype password",
  "re-enter password",
  "verify password",
  "pwdcheck",
  "passwort bestätigen",
  "passwort wiederholen",
];

/**
 * Words that name a card as a whole. They mean its number only on a field that names no other value
 * of a card.
 */
export const GeneralCardWords: readonly string[] = ["credit card", "cc", "carte"];

/**
 * Words that say nothing about what a "code" or "pin" is for. Beside any other word it is a code of
 * something else: a class code, a customer code.
 */
export const WordsBesideCode: readonly string[] = [
  ...["enter", "type", "input", "insert", "provide", "confirm", "confirmation", "please", "here"],
  ...["your", "the", "a", "an", "this", "is", "and", "to", "from", "in", "on", "by", "we", "you"],
  ...["sent", "received", "receive", "get", "generated", "digit", "digits", "number", "below"],
  ...["sms", "text", "message", "email", "phone", "mobile", "device", "app", "authenticator"],
  ...["login", "log", "sign", "code", "pin", "required", "optional"],
  // Parts of a name or id
  ...["txt", "tb", "inp", "field", "frm", "form", "box", "id", "name"],
  // German
  ...["geben", "sie", "ihr", "ihren", "den", "der", "bitte", "ein", "eingeben", "stellig"],
];

/** A label or placeholder that starts with one of these asks what to search for. */
export const SearchVerbs: readonly string[] = ["search", "find", "start typing", "suche", "suchen"];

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
      // Details of a job
      "job title",
      "job role",
      "job function",
      "company size",
      "number of employees",
      // Numbers and codes that no role stands for
      "activation code",
      "social security number",
      "driver license number",
      "license plate",
      // Contacts of a company
      "customer service",
      "customer service phone",
      "customer support",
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
    insideWords: ["username", "benutzername"],
  },
  password: {
    words: [
      ...AutoFillConstants.PasswordFieldNameTokens,
      ...AutoFillConstants.UpdatePasswordFieldKeywords,
      ...CurrentPasswordWords,
      "pass",
      "pwd",
      "passphrase",
      "passwort",
      "kennwort",
    ],
    insideWords: ["password", "passwd", "passwort", "kennwort"],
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
      ...ConfirmPasswordWords,
      "neues passwort",
      "neues kennwort",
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
    insideWords: ["email"],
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
      "org name",
      "school district",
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
      "suchen",
      "suchbegriff",
    ],
  },
};

/** What a form's own words can say about its purpose. */
export type FormTopic =
  "login" | "signUp" | "newsletter" | "search" | "contact" | "payment" | "recovery";

/** The words that name each topic, in a form's attributes and in the headings near it. */
export const FormVocabulary: Record<FormTopic, RoleVocabulary> = {
  login: {
    words: [...AutoFillConstants.StrongLoginHeadingKeywords, "anmelden", "einloggen"],
    insideWords: ["login", "signin"],
  },
  signUp: {
    words: [
      ...AutoFillConstants.RegistrationKeywords,
      ...SignUpAddressWords.words,
      ...AccountRegistrationWords,
    ],
    insideWords: SignUpAddressWords.insideWords,
  },
  newsletter: {
    words: [...AutoFillConstants.ComprehensiveNonLoginKeywords, "stay up to date"],
    insideWords: ["newsletter"],
  },
  search: {
    words: ["search", "find", "suche", "suchen"],
  },
  contact: {
    words: ["contact", "contact us", "get in touch", "enquiry", "inquiry", "feedback", "kontakt"],
    insideWords: ["kontakt"],
  },
  payment: {
    words: ["payment", "pay", "checkout", "billing", "credit card", "card details", "zahlung"],
    insideWords: ["checkout", "payment", "zahlung"],
  },
  recovery: {
    words: [
      ...ForgottenPasswordWords,
      "reset password",
      "reset your password",
      "password reset",
      "find your account",
      "find my account",
      "recover",
      "recovery",
      "account recovery",
      "passwort zurücksetzen",
    ],
  },
};
