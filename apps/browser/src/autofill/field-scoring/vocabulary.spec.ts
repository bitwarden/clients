import {
  AutoFillConstants,
  CreditCardAutoFillConstants,
  IdentityAutoFillConstants,
} from "../services/autofill-constants";

import { FieldRole, FieldRoles } from "./types";
import { FormTopic, FormVocabulary, Vocabulary } from "./vocabulary";

/** Every word list of today's heuristics that describes a role, and the role it describes. */
const roleOfList: Record<string, FieldRole> = {
  "AutoFill.EmailFieldNames": "email",
  "AutoFill.NewEmailFieldKeywords": "email",
  "AutoFill.AmbiguousUsernameFieldNames": "username",
  "AutoFill.TotpFieldNames": "oneTimeCode",
  "AutoFill.AbbreviatedTotpFieldNames": "oneTimeCode",
  "AutoFill.AmbiguousTotpFieldNames": "oneTimeCode",
  "AutoFill.SearchFieldNames": "searchTerm",
  "AutoFill.UpdatePasswordFieldKeywords": "password",
  "AutoFill.PasswordFieldNameTokens": "password",
  "AutoFill.FieldIgnoreList": "none",
  "AutoFill.RecoveryCodeFieldNames": "none",
  "CreditCard.AmbiguousCardHolderFieldNames": "cardholderName",
  "CreditCard.CardHolderFieldNames": "cardholderName",
  "CreditCard.CardHolderFieldNameValues": "cardholderName",
  "CreditCard.CardNumberFieldNames": "cardNumber",
  "CreditCard.CardNumberFieldNameValues": "cardNumber",
  "CreditCard.CardExpiryFieldNames": "cardExpirationDate",
  "CreditCard.CardExpiryFieldNameValues": "cardExpirationDate",
  "CreditCard.ExpiryMonthFieldNames": "cardExpirationMonth",
  "CreditCard.ExpiryYearFieldNames": "cardExpirationYear",
  "CreditCard.CVVFieldNames": "cardCvv",
  "CreditCard.CardBrandFieldNames": "cardType",
  "Identity.FullNameFieldNames": "fullName",
  "Identity.FullNameFieldNameValues": "fullName",
  "Identity.TitleFieldNames": "honorificPrefix",
  "Identity.FirstnameFieldNames": "firstName",
  "Identity.MiddlenameFieldNames": "middleName",
  "Identity.LastnameFieldNames": "lastName",
  "Identity.EmailFieldNames": "email",
  "Identity.AddressFieldNames": "addressLine1",
  "Identity.AddressFieldNameValues": "addressLine1",
  "Identity.Address1FieldNames": "addressLine1",
  "Identity.Address2FieldNames": "addressLine2",
  "Identity.Address3FieldNames": "addressLine3",
  "Identity.PostalCodeFieldNames": "postalCode",
  "Identity.CityFieldNames": "addressLevel2",
  "Identity.StateFieldNames": "addressLevel1",
  "Identity.CountryFieldNames": "country",
  "Identity.PhoneFieldNames": "phone",
  "Identity.UserNameFieldNames": "username",
  "Identity.CompanyFieldNames": "organization",
};

/** Lists that mix the words of several roles, checked word by word below. */
const mixedLists = [
  "AutoFill.UnambiguousUsernameFieldNames",
  "AutoFill.UsernameFieldNames",
  "AutoFill.AccountCreationFieldKeywords",
  "AutoFill.PasswordFieldExcludeList",
];

/** Lists that describe a form, and what they say about it. */
const topicOfList: Record<string, FormTopic> = {
  "AutoFill.RegistrationKeywords": "signUp",
  "AutoFill.StrongNonLoginKeywords": "newsletter",
  "AutoFill.ComprehensiveNonLoginKeywords": "newsletter",
  "AutoFill.StrongLoginHeadingKeywords": "login",
};

/** Lists of attributes, input types and formats. */
const listsWithoutWords = [
  "AutoFill.ExcludedAutofillLoginTypes",
  "AutoFill.ExcludedAutofillTypes",
  "AutoFill.ExcludedInlineMenuTypes",
  "AutoFill.FieldElements",
  "CreditCard.CardAttributes",
  "CreditCard.CardAttributesExtended",
  "CreditCard.MonthAbbr",
  "CreditCard.YearAbbrShort",
  "CreditCard.YearAbbrLong",
  "Identity.IdentityAttributes",
];

const wordLists = Object.fromEntries(
  Object.entries({
    AutoFill: AutoFillConstants,
    CreditCard: CreditCardAutoFillConstants,
    Identity: IdentityAutoFillConstants,
  }).flatMap(([owner, constants]) =>
    Object.entries(constants)
      .filter(([, value]) => Array.isArray(value) && value.every((v) => typeof v === "string"))
      .map(([name, value]) => [`${owner}.${name}`, value as string[]]),
  ),
);

describe("Vocabulary", () => {
  it("knows words for every role", () => {
    const rolesWithoutWords = Object.values(FieldRoles).filter(
      (role) => !Vocabulary[role]?.words.length,
    );

    expect(rolesWithoutWords).toEqual([]);
  });

  describe("the words of today's heuristics", () => {
    it("sorts every existing word list", () => {
      const sorted = [
        ...Object.keys(roleOfList),
        ...Object.keys(topicOfList),
        ...mixedLists,
        ...listsWithoutWords,
      ];

      expect(Object.keys(wordLists).sort()).toEqual(sorted.sort());
    });

    it.each(Object.entries(roleOfList))("holds every word of %s for the role %s", (list, role) => {
      expect(Vocabulary[role].words).toEqual(expect.arrayContaining(wordLists[list]));
    });

    it.each(Object.entries(topicOfList))("holds every word of %s for %s forms", (list, topic) => {
      expect(FormVocabulary[topic].words).toEqual(expect.arrayContaining(wordLists[list]));
    });

    it("holds every username word as a username or an email", () => {
      const known = [...Vocabulary.username.words, ...Vocabulary.email.words];

      expect(known).toEqual(expect.arrayContaining(AutoFillConstants.UsernameFieldNames));
    });

    it.each<[FieldRole, string[]]>([
      [
        "newPassword",
        [
          "create password",
          "create a password",
          "create account password",
          "create user password",
          "confirm password",
          "confirm account password",
          "confirm user password",
          "new password",
          "new-password",
          "neues passwort",
          "pwdcheck",
        ],
      ],
      ["username", ["new user", "neuer benutzer"]],
      ["email", ["new email", "new e-mail", "neue e-mail"]],
    ])("holds the account creation words of the role %s", (role, words) => {
      expect(AutoFillConstants.AccountCreationFieldKeywords).toEqual(expect.arrayContaining(words));
      expect(Vocabulary[role].words).toEqual(expect.arrayContaining(words));
    });

    it("holds the remaining account creation words for sign-up forms", () => {
      const roleWords = Object.values(Vocabulary).flatMap(({ words }) => words);
      const remaining = AutoFillConstants.AccountCreationFieldKeywords.filter(
        (word) => !roleWords.includes(word),
      );

      expect(remaining).toEqual(["register", "registration", "create an account"]);
      expect(FormVocabulary.signUp.words).toEqual(expect.arrayContaining(remaining));
    });

    it("holds every word that rules out a password as a word of another role", () => {
      const otherWords = [...Vocabulary.none.words, ...Vocabulary.oneTimeCode.words];

      expect(otherWords).toEqual(
        expect.arrayContaining(AutoFillConstants.PasswordFieldExcludeList),
      );
    });
  });

  describe("words of languages that join words", () => {
    it.each<[FieldRole, string[]]>([
      ["username", ["benutzername"]],
      ["password", ["passwort", "kennwort"]],
      ["honorificPrefix", ["anrede"]],
      ["firstName", ["vorname"]],
      ["lastName", ["nachname", "familienname"]],
      ["addressLine1", ["strasse", "adresse"]],
      ["postalCode", ["postleitzahl"]],
      ["addressLevel2", ["stadt", "wohnort"]],
      ["addressLevel1", ["bundesland"]],
      ["phone", ["telefon"]],
    ])("finds the words of the role %s inside longer words", (role, words) => {
      expect(Vocabulary[role].insideWords).toEqual(expect.arrayContaining(words));
    });

    it("looks inside longer words only for words it also knows on their own", () => {
      for (const { words, insideWords = [] } of Object.values(Vocabulary)) {
        expect(words).toEqual(expect.arrayContaining([...insideWords]));
      }
    });

    // Each of these is part of a common word that means something else.
    it.each([
      ["ort", "import"],
      ["land", "island"],
      ["firma", "confirmation"],
      ["mobil", "automobile"],
      ["handy", "handyman"],
    ])("does not look for %s inside longer words such as %s", (word, unrelated) => {
      expect(unrelated).toContain(word);
      const found = Object.values(Vocabulary).flatMap(({ insideWords = [] }) =>
        insideWords.filter((inside) => unrelated.includes(inside)),
      );

      expect(found).toEqual([]);
    });
  });

  describe("fields that want nothing", () => {
    it.each<[string, string[]]>([
      ["security questions", ["security question", "secret answer", "first pet", "maiden name"]],
      ["captcha", ["captcha", "recaptcha"]],
      ["coupon codes", ["coupon", "coupon code", "promo code", "discount code", "gift card"]],
      ["comments", ["comment", "comments", "message"]],
      ["details of a job", ["job title", "job role", "company size"]],
      ["numbers we do not hold", ["social security number", "license plate"]],
    ])("covers %s", (_, words) => {
      expect(Vocabulary.none.words).toEqual(expect.arrayContaining(words));
    });

    it("shares no word with a role we fill", () => {
      const filledWords = Object.entries(Vocabulary)
        .filter(([role]) => role !== FieldRoles.none)
        .flatMap(([, { words }]) => words);

      expect(Vocabulary.none.words.filter((word) => filledWords.includes(word))).toEqual([]);
    });
  });
});
