import type AutofillField from "../models/autofill-field";
import type AutofillForm from "../models/autofill-form";
import type AutofillPageDetails from "../models/autofill-page-details";
import { CreditCardAutoFillConstants } from "../services/autofill-constants";

import { listsOtherThanCountries, rolesOfOptions } from "./dropdown-options";
import { FieldRole, FieldSignal, FieldSignals, FormSignal, FormSignals } from "./types";
import {
  AccountRegistrationWords,
  ConfirmPasswordWords,
  CurrentPasswordWords,
  ForgottenPasswordWords,
  FormTopic,
  FormVocabulary,
  GeneralCardWords,
  NewAccountWords,
  RoleVocabulary,
  SearchVerbs,
  SignUpAddressWords,
  Vocabulary,
  WordsBesideCode,
} from "./vocabulary";
import { toWords } from "./words";

/** The fields that are judged together, see `groupFields`. */
export type FieldGroup = {
  form?: AutofillForm;
  /** The frame's address, for the fields outside any form. */
  pageAddress?: string;
  fields: readonly AutofillField[];
};

/** The roles each signal speaks for, on one field. */
export type RolesBySignal = Record<FieldSignal, ReadonlySet<FieldRole>>;

export type GroupSignals = {
  /** The form signals that are present. */
  form: ReadonlySet<FormSignal>;
  fields: ReadonlyMap<AutofillField, RolesBySignal>;
};

/** Labels can hold whole paragraphs. Words after this many are not read. */
const MaxWords = 60;
/** In a longer text, only the word before a code is about the code. */
const MostWordsAboutCode = 12;
/** A word this short turns up by chance where a text falls apart into pieces, as an id does. */
const ShortWord = 3;
/** A group with more text fields than this has "many". */
const ManyTextFields = 4;
/** This many text fields with the name of a list are a row of it. */
const FewestInListRow = 3;

const cardRoles: ReadonlySet<FieldRole> = new Set<FieldRole>([
  "cardholderName",
  "cardNumber",
  "cardExpirationDate",
  "cardExpirationMonth",
  "cardExpirationYear",
  "cardCvv",
  "cardType",
]);
const nameRoles: ReadonlySet<FieldRole> = new Set<FieldRole>([
  "fullName",
  "firstName",
  "middleName",
  "lastName",
]);
const addressRoles: ReadonlySet<FieldRole> = new Set<FieldRole>([
  "streetAddress",
  "addressLine1",
  "addressLine2",
  "addressLine3",
  "addressLevel1",
  "addressLevel2",
  "addressLevel3",
  "addressLevel4",
  "postalCode",
]);
const passwordRoles: ReadonlySet<FieldRole> = new Set<FieldRole>(["password", "newPassword"]);
const emailRoles: ReadonlySet<FieldRole> = new Set<FieldRole>(["email"]);
const phoneRoles: ReadonlySet<FieldRole> = new Set<FieldRole>(["phone"]);
const usernameRoles: ReadonlySet<FieldRole> = new Set<FieldRole>(["username"]);
const currentPassword: ReadonlySet<FieldRole> = new Set<FieldRole>(["password"]);
const nothingToFill: ReadonlySet<FieldRole> = new Set<FieldRole>(["none"]);
const noRoles: ReadonlySet<FieldRole> = new Set<FieldRole>();

/**
 * The role each `autocomplete` field name stands for. Every other token, such as `section-*`,
 * `billing` or `off`, says nothing about the role.
 */
const roleOfAutocomplete: ReadonlyMap<string, FieldRole> = new Map<string, FieldRole>([
  ["username", "username"],
  ["nickname", "username"],
  ["current-password", "password"],
  ["new-password", "newPassword"],
  ["one-time-code", "oneTimeCode"],
  ["name", "fullName"],
  ["honorific-prefix", "honorificPrefix"],
  ["given-name", "firstName"],
  ["additional-name", "middleName"],
  ["family-name", "lastName"],
  ["honorific-suffix", "honorificSuffix"],
  ["email", "email"],
  ["tel", "phone"],
  ["tel-national", "phone"],
  ["tel-country-code", "phoneCountryCode"],
  ["tel-area-code", "phoneAreaCode"],
  ["tel-local", "phoneLocal"],
  ["tel-extension", "phoneExtension"],
  ["organization", "organization"],
  ["organization-title", "none"],
  ["street-address", "streetAddress"],
  ["address-line1", "addressLine1"],
  ["address-line2", "addressLine2"],
  ["address-line3", "addressLine3"],
  ["address-level1", "addressLevel1"],
  ["address-level2", "addressLevel2"],
  ["address-level3", "addressLevel3"],
  ["address-level4", "addressLevel4"],
  ["postal-code", "postalCode"],
  ["country", "country"],
  ["country-name", "country"],
  ["bday", "birthdate"],
  ["bday-day", "birthdateDay"],
  ["bday-month", "birthdateMonth"],
  ["bday-year", "birthdateYear"],
  ["cc-name", "cardholderName"],
  ["cc-given-name", "cardholderName"],
  ["cc-additional-name", "cardholderName"],
  ["cc-family-name", "cardholderName"],
  ["cc-number", "cardNumber"],
  ["cc-exp", "cardExpirationDate"],
  ["cc-exp-month", "cardExpirationMonth"],
  ["cc-exp-year", "cardExpirationYear"],
  ["cc-csc", "cardCvv"],
  ["cc-type", "cardType"],
]);

/** Input types that take a line of text. An input without a type is one as well. */
const textInputTypes: ReadonlySet<string> = new Set(["text", "email", "tel", "number", "url"]);

/** The longest phrase found for each name, written without spaces. */
type Matches<Name> = Map<Name, string>;

/** A phrase found in a text, and the first and last of the text's words that it takes up. */
type Found<Name> = { name: Name; phrase: string; first: number; last: number };

/**
 * Prepares a vocabulary for searching. A phrase matches when it starts and ends where words of the
 * text do, however the text splits it: "first name", "firstName" and "firstname" are the same. Only a
 * short word has to be one word in the text too, so that "size__c-c41" does not hold "cc".
 */
function createFinder<Name extends string>(vocabulary: Record<Name, RoleVocabulary>) {
  const namesOfPhrase = new Map<string, Set<Name>>();
  const namesOfShortWord = new Map<string, Set<Name>>();
  const insideWords: [string, Name][] = [];
  let longestPhrase = 0;

  for (const name of Object.keys(vocabulary) as Name[]) {
    for (const phrase of vocabulary[name].words) {
      const words = toWords(phrase);
      const joined = words.join("");
      const isShortWord = words.length === 1 && joined.length <= ShortWord;
      const names = isShortWord ? namesOfShortWord : namesOfPhrase;
      names.set(joined, (names.get(joined) ?? new Set()).add(name));
      longestPhrase = Math.max(longestPhrase, joined.length);
    }
    for (const word of vocabulary[name].insideWords ?? []) {
      insideWords.push([toWords(word).join(""), name]);
    }
  }

  /** `keep` chooses which of the phrases found in a text count. */
  return (
    texts: readonly unknown[],
    keep: (found: Found<Name>[], words: readonly string[]) => Found<Name>[] = (found) => found,
  ): Matches<Name> => {
    const matches: Matches<Name> = new Map();
    for (const text of texts) {
      // Collected page details are not always what their type says.
      if (typeof text !== "string" || !text) {
        continue;
      }
      const words = toWords(text).slice(0, MaxWords);
      const found: Found<Name>[] = [];
      for (let first = 0; first < words.length; first++) {
        const add = (name: Name, phrase: string, last = first) =>
          found.push({ name, phrase, first, last });

        namesOfShortWord.get(words[first])?.forEach((name) => add(name, words[first]));
        let joined = "";
        for (let last = first; last < words.length && joined.length < longestPhrase; last++) {
          joined += words[last];
          namesOfPhrase.get(joined)?.forEach((name) => add(name, joined, last));
        }
        for (const [word, name] of insideWords) {
          if (words[first].includes(word)) {
            add(name, word);
          }
        }
      }
      for (const { name, phrase } of keep(found, words)) {
        if (phrase.length > (matches.get(name)?.length ?? 0)) {
          matches.set(name, phrase);
        }
      }
    }
    return matches;
  };
}

/** Finds the roles that a field's texts name. */
function findRoles({ type }: AutofillField, texts: readonly unknown[]): Matches<FieldRole> {
  return findInVocabulary(texts, (found, words) => {
    const kept = readInContext(found, words, type === "password");
    const verb = searchVerbOf(words);
    return verb
      ? [
          ...kept.filter(({ name }) => rolesOfSearchText.has(name)),
          { name: "searchTerm", phrase: verb.join(""), first: 0, last: verb.length - 1 },
        ]
      : kept;
  });
}

/**
 * Finds the roles that a field's names and ids name. They are not sentences: "search_address1" is as
 * likely an address as a search, unless `asksToSearch` says that the field's label or placeholder
 * asks for one.
 */
function findRolesInAttributes(
  { type }: AutofillField,
  texts: readonly unknown[],
  asksToSearch: boolean,
): Matches<FieldRole> {
  return findInVocabulary(texts, (found, words) => {
    const kept = readInContext(found, words, type === "password");
    return asksToSearch && kept.some(({ name }) => name === "searchTerm")
      ? kept.filter(({ name }) => rolesOfSearchText.has(name))
      : kept;
  });
}

/** Chooses the phrases of a text that say what the field holds. */
function readInContext(
  found: Found<FieldRole>[],
  words: readonly string[],
  isPasswordInput: boolean,
): Found<FieldRole>[] {
  const kept = outsideLongerPhrases(found).filter(
    ({ phrase, first, last }) =>
      !monthAndYear.test(phrase) || (words[first - 1] !== day && words[last + 1] !== day),
  );
  const without = (phrases: ReadonlySet<string>) =>
    kept.filter(({ name, phrase }) => name !== "oneTimeCode" || !phrases.has(phrase));

  // There, a PIN is the password whatever it is for, and the "code" of "PIN code" is the PIN.
  if (isPasswordInput && words.includes(pin)) {
    return without(codeOnly);
  }
  return isCodeOfSomethingElse(words) ? without(weakCodePhrases) : kept;
}

/**
 * Drops a phrase inside a longer one of another role: the "address" of "email address" is no
 * address.
 */
function outsideLongerPhrases(found: Found<FieldRole>[]): Found<FieldRole>[] {
  return found.filter(
    (inner) =>
      !found.some(
        (outer) =>
          outer.name !== inner.name &&
          outer.first <= inner.first &&
          outer.last >= inner.last &&
          outer.last - outer.first > inner.last - inner.first,
      ),
  );
}

/**
 * True if a "code" in the text is one for something else, as in "class code". In a long text only
 * the word before the code counts, since the others may be about anything.
 */
function isCodeOfSomethingElse(words: readonly string[]): boolean {
  return words.length <= MostWordsAboutCode
    ? !words.every(saysNothingOfCode)
    : !words.some(
        (word, i) => weakCodePhrases.has(word) && (i === 0 || saysNothingOfCode(words[i - 1])),
      );
}

function saysNothingOfCode(word: string): boolean {
  return wordsBesideCode.has(word) || /^\d+$/.test(word);
}

/**
 * True if the word right before a "code" says that it is one for something else. Unlike above, the
 * rest of the text does not count: "the code from Google Authenticator" is a one-time code.
 */
function namesOtherCode(text: unknown): boolean {
  return (
    typeof text === "string" &&
    toWords(text)
      .slice(0, MaxWords)
      .some((word, i, words) => codeOnly.has(word) && i > 0 && !saysNothingOfCode(words[i - 1]))
  );
}

/**
 * The words for searching that a text starts with. "Search by name or email" names what to search
 * for, not what the field holds.
 */
function searchVerbOf(words: readonly string[]): readonly string[] | undefined {
  return searchVerbs.find((verb) => verb.every((word, i) => word === words[i]));
}

function asksToSearch(text: unknown): boolean {
  return typeof text === "string" && searchVerbOf(toWords(text)) != null;
}

const wordsBesideCode: ReadonlySet<string> = new Set(WordsBesideCode.flatMap(toWords));
/** The formats of an expiry date, written without spaces. With a day beside it, it is another date. */
const monthAndYear = /^(mmyy(yy)?|(yy)?yymm)$/;
const day = "dd";
const pin = "pin";
const codeOnly: ReadonlySet<string> = new Set(["code"]);
const weakCodePhrases: ReadonlySet<string> = new Set([...codeOnly, pin]);
const searchVerbs: readonly string[][] = SearchVerbs.map(toWords);
const rolesOfSearchText: ReadonlySet<FieldRole> = new Set<FieldRole>(["searchTerm", "none"]);

const findInVocabulary = createFinder(Vocabulary);
const findInFormVocabulary = createFinder(FormVocabulary);
const findNewAccount = createFinder({ newAccount: { words: [...NewAccountWords] } });
const findPasswordHelp = createFinder({ help: { words: [...ForgottenPasswordWords] } });
const findSignUpAddress = createFinder({ signUp: SignUpAddressWords });
const findAccountRegistration = createFinder({
  newAccount: { words: [...AccountRegistrationWords] },
});

/** Written without spaces, as the finder returns them. */
const phrasesOf = (words: readonly string[]): ReadonlySet<string> =>
  new Set(words.map((phrase) => toWords(phrase).join("")));
const currentPasswordPhrases = phrasesOf(CurrentPasswordWords);
const confirmPasswordPhrases = phrasesOf(ConfirmPasswordWords);
const generalCardPhrases = phrasesOf(GeneralCardWords);
const ambiguousNames = phrasesOf(CreditCardAutoFillConstants.AmbiguousCardHolderFieldNames);

/** Finds the topics that a form's texts name. "Find" is no search in a text about an account. */
function findTopics(texts: readonly unknown[]): Matches<FormTopic> {
  return findInFormVocabulary(texts, (found, words) =>
    words.includes("account")
      ? found.filter(({ name, phrase }) => name !== "search" || phrase !== "find")
      : found,
  );
}

/** True for "Forgot your password?", but not if the text also names what a field holds. */
function onlyOffersPasswordHelp(field: AutofillField, text: unknown): boolean {
  return (
    findPasswordHelp([text]).size > 0 &&
    [...findRoles(field, [text]).keys()].every((role) => role === "none" || role === "password")
  );
}

/** The words found in each text of a field. */
type FieldWords = {
  label: Matches<FieldRole>;
  nameOrId: Matches<FieldRole>;
  placeholderOrTitle: Matches<FieldRole>;
};

/** What a field says about itself, before its neighbours are considered. */
type FieldEvidence = FieldWords & {
  longestMatch: ReadonlySet<FieldRole>;
  autocomplete: ReadonlySet<FieldRole>;
  /**
   * The roles the field most plainly names: those with the longest words, narrowed down by
   * `autocomplete` where the two agree. `autocomplete` alone counts if there are no words.
   */
  named: ReadonlySet<FieldRole>;
};

function readField(field: AutofillField): FieldEvidence {
  const hasOwnLabel = !!(field["label-tag"] || field["label-aria"] || field["label-data"]);
  // Text around a field may belong to another one, so it counts only without a real label.
  const labels = hasOwnLabel
    ? [field["label-tag"], field["label-aria"], field["label-data"]]
    : [field["label-left"], field["label-top"]].filter(
        (text) => !onlyOffersPasswordHelp(field, text),
      );
  const label = findRoles(field, labels);
  const placeholderOrTitle = findRoles(field, [field.placeholder, field.title]);
  const nameOrId = findRolesInAttributes(
    field,
    [field.htmlName, field.htmlID, field["data-stripe"]],
    [...labels, field.placeholder].some(asksToSearch),
  );
  const isOtherCode =
    nameOrId.get("oneTimeCode") === "code" &&
    !label.has("oneTimeCode") &&
    !placeholderOrTitle.has("oneTimeCode") &&
    [...labels, field.placeholder].some(namesOtherCode);
  if (isOtherCode) {
    nameOrId.delete("oneTimeCode");
  }

  const evidence = withoutGeneralCardWords(
    withPinAsPassword(
      field,
      evidenceFrom({ label, nameOrId, placeholderOrTitle }, rolesOfAutocomplete(field)),
    ),
  );
  if (!isDropdown(field)) {
    return evidence;
  }
  const isCountryInWordsOnly =
    wordsOf(evidence).some((matches) => matches.has("country")) && listsOtherThanCountries(field);
  // Nobody picks their email from a list. The word is about the form, as in "emailsignup_topic".
  return withoutWords(
    evidence,
    (role) => role === "email" || (role === "country" && isCountryInWordsOnly),
  );
}

function evidenceFrom(words: FieldWords, autocomplete: ReadonlySet<FieldRole>): FieldEvidence {
  const longestMatch = rolesWithLongestMatch([
    words.label,
    words.nameOrId,
    words.placeholderOrTitle,
  ]);
  const agreed = new Set([...longestMatch].filter((role) => autocomplete.has(role)));

  return {
    ...words,
    longestMatch,
    autocomplete,
    named: agreed.size ? agreed : longestMatch.size ? longestMatch : autocomplete,
  };
}

/** The same evidence without some of the words found. */
function withoutWords(
  { label, nameOrId, placeholderOrTitle, autocomplete }: FieldEvidence,
  isLeftOut: (role: FieldRole, phrase: string) => boolean,
): FieldEvidence {
  const strip = (matches: Matches<FieldRole>): Matches<FieldRole> =>
    new Map([...matches].filter(([role, phrase]) => !isLeftOut(role, phrase)));

  return evidenceFrom(
    {
      label: strip(label),
      nameOrId: strip(nameOrId),
      placeholderOrTitle: strip(placeholderOrTitle),
    },
    autocomplete,
  );
}

/**
 * Takes "PIN" for the password on a password input, unless something else there names a code. Many
 * logins ask for a PIN in place of a password, and it is saved as one.
 */
function withPinAsPassword({ type }: AutofillField, evidence: FieldEvidence): FieldEvidence {
  const codePhrases = wordsOf(evidence)
    .map((matches) => matches.get("oneTimeCode"))
    .filter((phrase) => phrase != null);
  if (
    type !== "password" ||
    !codePhrases.length ||
    codePhrases.some((phrase) => phrase !== pin) ||
    evidence.autocomplete.has("oneTimeCode")
  ) {
    return evidence;
  }
  const rename = (matches: Matches<FieldRole>): Matches<FieldRole> =>
    new Map(
      [...matches].map(([role, phrase]) => [role === "oneTimeCode" ? "password" : role, phrase]),
    );
  return evidenceFrom(
    {
      label: rename(evidence.label),
      nameOrId: rename(evidence.nameOrId),
      placeholderOrTitle: rename(evidence.placeholderOrTitle),
    },
    evidence.autocomplete,
  );
}

/**
 * Takes a general "credit card" for no card number on a field that names another card value. It
 * then says what the form is about, as in "payment[credit_card][cvv]".
 */
function withoutGeneralCardWords(evidence: FieldEvidence): FieldEvidence {
  const namesAnotherValue =
    [...evidence.autocomplete].some(isOtherCardValue) ||
    wordsOf(evidence).some((matches) =>
      [...matches].some(
        // A plain "name" may be anybody's.
        ([role, phrase]) => isOtherCardValue(role) && !ambiguousNames.has(phrase),
      ),
    );
  return namesAnotherValue
    ? withoutWords(
        evidence,
        (role, phrase) => role === "cardNumber" && generalCardPhrases.has(phrase),
      )
    : evidence;
}

function isOtherCardValue(role: FieldRole): boolean {
  return cardRoles.has(role) && role !== "cardNumber";
}

/**
 * Takes "number" on its own for no card number. It counts beside a card field only: elsewhere it is
 * part of an order number or a number of guests.
 */
function withoutLoneNumber(evidence: FieldEvidence): FieldEvidence {
  return withoutWords(evidence, (role, phrase) => role === "cardNumber" && phrase === "number");
}

function wordsOf({ label, nameOrId, placeholderOrTitle }: FieldWords): Matches<FieldRole>[] {
  return [label, nameOrId, placeholderOrTitle];
}

function rolesWithLongestMatch(sources: Matches<FieldRole>[]): Set<FieldRole> {
  let longest = 0;
  let roles = new Set<FieldRole>();
  for (const matches of sources) {
    for (const [role, { length }] of matches) {
      if (length > longest) {
        longest = length;
        roles = new Set();
      }
      if (length === longest) {
        roles.add(role);
      }
    }
  }
  return roles;
}

function rolesOfAutocomplete({ autoCompleteType, type }: AutofillField): Set<FieldRole> {
  const autocomplete: unknown = autoCompleteType;
  const roles = new Set<FieldRole>();
  if (typeof autocomplete === "string") {
    for (const token of autocomplete.toLowerCase().split(/\s+/)) {
      const role = roleOfAutocomplete.get(token);
      // On any other input, sites use "new-password" to keep the browser from suggesting values.
      if (role && (role !== "newPassword" || type === "password")) {
        roles.add(role);
      }
    }
  }
  return roles;
}

/**
 * Splits a frame's fields into groups, in page order. A search box outside any form says nothing
 * about the other formless fields, so it is a group of its own.
 */
export function groupFields({
  fields,
  forms,
  documentUrl,
  url,
}: AutofillPageDetails): FieldGroup[] {
  const fieldsByForm = new Map<string | AutofillField | null, AutofillField[]>();
  for (const field of fields) {
    const key = field.form || (isSearchBox(field) ? field : null);
    const group = fieldsByForm.get(key);
    if (group) {
      group.push(field);
    } else {
      fieldsByForm.set(key, [field]);
    }
  }
  return [...fieldsByForm].map(([key, grouped]) => ({
    form: typeof key === "string" ? forms?.[key] : undefined,
    pageAddress: key === null ? documentUrl || url : undefined,
    fields: grouped,
  }));
}

function isSearchBox(field: AutofillField): boolean {
  return isTextInput(field) && isOnly(readField(field).named, "searchTerm");
}

/**
 * Reads the evidence for every field of a group and for the group as a whole.
 *
 * Once a password is visible, the group is judged by its visible fields: pages often keep a second
 * form hidden beside the one in use. Without one, hidden fields count, because the first of two
 * login screens may hide its password.
 */
export function extractSignals({ form, pageAddress, fields }: FieldGroup): GroupSignals {
  const read = withoutSharedAutocomplete(
    withoutListRows(fields.map((field) => [field, readField(field)] as const)),
  );
  const hasCardFields = read.some(([, found]) => plainlyNamesCard(found));
  const evidence = new Map(
    hasCardFields ? read : read.map(([field, found]) => [field, withoutLoneNumber(found)]),
  );
  const cardNumberNearby =
    hasCardFields && read.some(([, { named }]) => isOnly(named, "cardNumber"));

  const besidePassword = textFieldBesidePassword(evidence);
  const visible = [...evidence].filter(([field]) => field.viewable);
  const showsPassword = visible.some(([{ type }]) => type === "password");
  const inUse = showsPassword ? new Map(visible) : evidence;

  const isOnlyPassword = [...inUse.keys()].filter(({ type }) => type === "password").length === 1;

  const rolesBySignal = new Map<AutofillField, RolesBySignal>();
  for (const [field, found] of evidence) {
    rolesBySignal.set(field, {
      [FieldSignals.PasswordType]: rolesOfPasswordType(field, found, {
        hasCardFields,
        isOnlyPassword,
      }),
      [FieldSignals.Autocomplete]: found.autocomplete,
      // A card form also asks for things that are not on the card. They gain nothing from it.
      [FieldSignals.CardNumberNearby]: cardNumberNearby
        ? only(cardRoles, rolesSaidBy(found))
        : noRoles,
      [FieldSignals.Label]: new Set(found.label.keys()),
      [FieldSignals.NameOrId]: new Set(found.nameOrId.keys()),
      [FieldSignals.InputType]: rolesOfInputType(field.type),
      [FieldSignals.PlaceholderOrTitle]: new Set(found.placeholderOrTitle.keys()),
      [FieldSignals.BesidePassword]: field === besidePassword ? usernameRoles : noRoles,
      [FieldSignals.DropdownOptions]: only(rolesOfOptions(field), rolesSaidBy(found)),
      [FieldSignals.LongestMatch]: found.longestMatch,
    });
  }

  const fromFields = signalsFromFields(
    inUse,
    [...inUse.values()].some((found) => plainlyNamesCard(found)),
  );
  const visibleTextFields = visible.map(([field]) => field).filter(isTextInput);
  const loneTextField = visibleTextFields.length === 1 ? visibleTextFields[0] : undefined;
  // With more text fields, the address says more about the page than about the group.
  const pagePath = loneTextField ? pathOf(pageAddress) : "";

  return {
    fields: rolesBySignal,
    form: new Set([
      ...fromFields,
      ...(form ? signalsFromWords(form) : []),
      ...signalsFromFormTexts([pagePath]),
      ...(loneTextField && !showsPassword && speaksOfRecovery(loneTextField)
        ? [FormSignals.RecoveryWordsInForm]
        : []),
      ...(hasSignUpAddress(form ? pathOf(form.htmlAction) : pagePath, fromFields)
        ? [FormSignals.HasSignUpAddress]
        : []),
      ...(form && namesNewAccount(form, inUse) ? [FormSignals.NamesNewAccount] : []),
    ]),
  };
}

/** Beside a password, "Forgot your password?" would only be the link that every login has. */
function speaksOfRecovery(field: AutofillField): boolean {
  return findTopics([field["label-left"], field["label-top"], field["label-right"]]).has(
    "recovery",
  );
}

function hasSignUpAddress(path: string, fromFields: readonly FormSignal[]): boolean {
  return (
    (!fromFields.includes(FormSignals.NoPassword) ||
      fromFields.includes(FormSignals.HasLoneEmail)) &&
    findSignUpAddress([path]).size > 0
  );
}

function namesNewAccount(
  form: AutofillForm,
  evidence: ReadonlyMap<AutofillField, FieldEvidence>,
): boolean {
  const fields = [...evidence];
  const asksFor = (roles: ReadonlySet<FieldRole>) =>
    fields.some(([, { named }]) => [...named].some((role) => roles.has(role)));
  return (
    fields.every(([{ type }]) => type !== "password") &&
    fields.some(([field, found]) => isEmail(field, found)) &&
    [nameRoles, phoneRoles, addressRoles].some(asksFor) &&
    findAccountRegistration([pathOf(form.htmlAction), nearestTellingHeading(form)?.heading]).size >
      0
  );
}

/**
 * Whether anything tells what a group of fields is for: a text beside a field, a word or
 * `autocomplete` that speaks for a role, or the wording of the form or page address.
 */
export function hasCue({ form, pageAddress, fields }: FieldGroup): boolean {
  return (
    fields.some(hasLabelOrPlaceholder) ||
    fields.some((field) => rolesSaidBy(readField(field)).size > 0) ||
    (form ? signalsFromWords(form) : signalsFromFormTexts([pathOf(pageAddress)])).length > 0
  );
}

/**
 * Takes the words from the rows of a list, whose fields share a name such as "guests[]". They ask
 * about other people or things: "Email, Row 1" is not the user's email. A name or `autocomplete`
 * that says what the field holds still counts, and so does a code split over several inputs.
 */
function withoutListRows(
  read: (readonly [AutofillField, FieldEvidence])[],
): (readonly [AutofillField, FieldEvidence])[] {
  const sizes = new Map<string, number>();
  for (const [field] of read) {
    if (isTextInput(field) && field.htmlName?.endsWith("[]")) {
      sizes.set(field.htmlName, (sizes.get(field.htmlName) ?? 0) + 1);
    }
  }
  return read.map(([field, found]) => {
    const isInListRow =
      isTextInput(field) &&
      (sizes.get(field.htmlName ?? "") ?? 0) >= FewestInListRow &&
      !found.nameOrId.size &&
      !found.named.has("oneTimeCode");
    return [field, isInListRow ? withoutWords(found, () => true) : found] as const;
  });
}

/**
 * Takes an `autocomplete` value that several dropdowns declare from those whose own words do not name
 * its role, if the words of another one do. Pages copy the value of "State" to unrelated questions.
 */
function withoutSharedAutocomplete(
  read: (readonly [AutofillField, FieldEvidence])[],
): (readonly [AutofillField, FieldEvidence])[] {
  const valueOf = ({ autoCompleteType }: AutofillField) => autoCompleteType?.trim().toLowerCase();
  const namesItsRole = (found: FieldEvidence) =>
    wordsOf(found).some((matches) => [...found.autocomplete].some((role) => matches.has(role)));
  const valuesInWords = new Set(
    read
      .filter(([field, found]) => isDropdown(field) && namesItsRole(found))
      .map(([field]) => valueOf(field)),
  );
  return read.map(([field, found]) => {
    const isCopied =
      isDropdown(field) &&
      found.autocomplete.size > 0 &&
      !namesItsRole(found) &&
      valuesInWords.has(valueOf(field));
    return [field, isCopied ? evidenceFrom(found, noRoles) : found] as const;
  });
}

/**
 * The only visible text field beside the only visible password. It is the username, whatever it is
 * called, unless nothing says that it is there to be filled in.
 */
function textFieldBesidePassword(
  evidence: ReadonlyMap<AutofillField, FieldEvidence>,
): AutofillField | undefined {
  const visible = [...evidence].filter(([field]) => field.viewable);
  const passwords = visible.filter(([{ type }]) => type === "password");
  const textFields = visible.filter(([field, found]) => isTextInput(field) && !wantsNothing(found));
  if (passwords.length !== 1 || textFields.length !== 1) {
    return undefined;
  }
  const [[field]] = textFields;
  return hasLabelOrPlaceholder(field) ? field : undefined;
}

/** A captcha often calls itself a "security code" in its label and a captcha in its name only. */
function wantsNothing(found: FieldEvidence): boolean {
  return (
    isOnly(found.named, "none") ||
    wordsOf(found).some((matches) => matches.get("none")?.includes("captcha"))
  );
}

function hasLabelOrPlaceholder(field: AutofillField): boolean {
  return [
    ...[field["label-tag"], field["label-aria"], field["label-data"]],
    ...[field["label-left"], field["label-top"], field.placeholder],
  ].some((text: unknown) => typeof text === "string" && toWords(text).length > 0);
}

/**
 * A password input may also mask a code. No saved password belongs there, unless something on the
 * field names a password as well. A masked code in a card form is the one of the card.
 *
 * A form's only password is a new one only if something on the field says so.
 */
function rolesOfPasswordType(
  { type }: AutofillField,
  found: FieldEvidence,
  { hasCardFields, isOnlyPassword }: { hasCardFields: boolean; isOnlyPassword: boolean },
): ReadonlySet<FieldRole> {
  if (type !== "password") {
    return noRoles;
  }
  const said = rolesSaidBy(found);
  if ([...passwordRoles].some((role) => said.has(role))) {
    return passwordRoles;
  }
  if (!hasCardFields && found.named.has("oneTimeCode")) {
    return nothingToFill;
  }
  return isOnlyPassword ? currentPassword : passwordRoles;
}

function rolesOfInputType(type: string | undefined): ReadonlySet<FieldRole> {
  return type === "email" ? emailRoles : type === "tel" ? phoneRoles : noRoles;
}

/** Every role that a field's own words or `autocomplete` speak for. */
function rolesSaidBy(found: FieldEvidence): ReadonlySet<FieldRole> {
  return new Set([
    ...wordsOf(found).flatMap((matches) => [...matches.keys()]),
    ...found.autocomplete,
  ]);
}

function only(roles: ReadonlySet<FieldRole>, said: ReadonlySet<FieldRole>): ReadonlySet<FieldRole> {
  return new Set([...roles].filter((role) => said.has(role)));
}

/**
 * True for a field that can only be a card field. "Number" on its own is not enough: it may as
 * well be a customer number.
 */
function plainlyNamesCard(evidence: FieldEvidence) {
  const { named, autocomplete } = evidence;
  if (!named.size || ![...named].every((role) => cardRoles.has(role))) {
    return false;
  }
  if (!isOnly(named, "cardNumber") || autocomplete.has("cardNumber")) {
    return true;
  }
  return wordsOf(evidence).some((matches) => {
    const phrase = matches.get("cardNumber");
    return phrase != null && phrase !== "number";
  });
}

function namesCurrentPassword(evidence: FieldEvidence): boolean {
  return namesWith(evidence, "password", currentPasswordPhrases);
}

function namesConfirmation(evidence: FieldEvidence): boolean {
  return namesWith(evidence, "newPassword", confirmPasswordPhrases);
}

/** True if one of the phrases names the role in a text of the field. */
function namesWith(
  evidence: FieldEvidence,
  role: FieldRole,
  phrases: ReadonlySet<string>,
): boolean {
  return wordsOf(evidence).some((matches) => {
    const phrase = matches.get(role);
    return phrase != null && phrases.has(phrase);
  });
}

function isOnly(roles: ReadonlySet<FieldRole>, role: FieldRole): boolean {
  return roles.size === 1 && roles.has(role);
}

function signalsFromFields(
  evidence: ReadonlyMap<AutofillField, FieldEvidence>,
  hasCardFields: boolean,
): FormSignal[] {
  const fields = [...evidence.keys()];
  const all = [...evidence.values()];
  const passwordFields = fields.filter(({ type }) => type === "password");
  const passwords = passwordFields.length;
  const textFields = fields.filter(isTextInput);
  // One code is often split over an input for each digit. That makes no long form.
  const codeFields = textFields.filter((f) => isOnly(evidence.get(f)!.named, "oneTimeCode"));
  const textFieldCount = textFields.length - Math.max(codeFields.length - 1, 0);
  const names = (roles: ReadonlySet<FieldRole>) =>
    all.some(({ named }) => [...named].some((role) => roles.has(role)));
  const declares = (role: FieldRole) => all.some(({ autocomplete }) => autocomplete.has(role));

  const declaresCurrentPassword = declares("password") || all.some(namesCurrentPassword);
  const hasCodeField = !hasCardFields && all.some(({ named }) => named.has("oneTimeCode"));
  const showsPasswordOrTextArea = fields.some(
    (field) => field.viewable && (field.type === "password" || isTextArea(field)),
  );

  const present: Partial<Record<FormSignal, boolean>> = {
    [FormSignals.NoPassword]: passwords === 0,
    [FormSignals.OnePassword]: passwords === 1,
    [FormSignals.SeveralPasswords]: passwords > 1,
    [FormSignals.SingleTextField]: textFieldCount === 1,
    [FormSignals.ManyTextFields]: textFieldCount > ManyTextFields,
    [FormSignals.HasUsernameField]: textFields.some((f) => evidence.get(f)?.named.has("username")),
    [FormSignals.HasCodeField]: hasCodeField,
    [FormSignals.HasCodeStep]: hasCodeField && !showsPasswordOrTextArea,
    [FormSignals.HasLoneEmail]:
      passwords === 0 &&
      textFields.length === 1 &&
      isEmail(textFields[0], evidence.get(textFields[0])!),
    [FormSignals.HasNameFields]: names(nameRoles),
    [FormSignals.HasAddressFields]: names(addressRoles),
    [FormSignals.HasCardFields]: hasCardFields,
    [FormSignals.HasSearchField]: all.some(({ named }) => isOnly(named, "searchTerm")),
    [FormSignals.HasTextArea]: fields.some(isTextArea),
    [FormSignals.DeclaresNewPassword]: declares("newPassword"),
    [FormSignals.DeclaresCurrentPassword]: declaresCurrentPassword,
    [FormSignals.AsksForNewAccount]: fields.some(asksForNewAccount),
    [FormSignals.ConfirmsNewPassword]:
      passwords > 1 &&
      !declaresCurrentPassword &&
      passwordFields.some((field) => namesConfirmation(evidence.get(field)!)),
  };
  return Object.values(FormSignals).filter((signal) => present[signal]);
}

/** A checkbox does not count: "Create an account" is an option on many checkout forms. */
function asksForNewAccount(field: AutofillField): boolean {
  return (
    (field.type === "password" || isTextInput(field)) &&
    findNewAccount([
      ...[field["label-tag"], field["label-aria"], field["label-data"], field.placeholder],
      ...[field.htmlName, field.htmlID],
    ]).size > 0
  );
}

function isEmail({ type }: AutofillField, { named }: FieldEvidence): boolean {
  return type === "email" || named.has("email");
}

function isTextInput({ tagName, type }: AutofillField): boolean {
  return (tagName ?? "input") === "input" && (!type || textInputTypes.has(type));
}

function isDropdown({ tagName, type }: AutofillField): boolean {
  return tagName === "select" || type === "select-one" || type === "select-multiple";
}

function isTextArea({ tagName, type }: AutofillField): boolean {
  return type === "textarea" || tagName === "textarea";
}

function signalsFromWords(form: AutofillForm): FormSignal[] {
  const inHeading: Iterable<FormTopic> = nearestTellingHeading(form)?.topics.keys() ?? [];

  return [
    ...signalsFromFormTexts([form.htmlID, form.htmlName, form.htmlClass, pathOf(form.htmlAction)]),
    ...[...inHeading].map((topic) => `${topic}WordsInHeading` as const),
  ];
}

/** Headings are ordered closest first. A nearer one says more than one further away. */
function nearestTellingHeading({
  htmlAncestorHeadings,
}: AutofillForm): { heading: string; topics: Matches<FormTopic> } | undefined {
  return htmlAncestorHeadings
    ?.map((heading) => ({ heading, topics: findTopics([heading]) }))
    .find(({ topics }) => topics.size > 0);
}

function signalsFromFormTexts(texts: readonly unknown[]): FormSignal[] {
  return [...findTopics(texts).keys()].map((topic) => `${topic}WordsInForm` as const);
}

/**
 * The path of an address, and the route after "#" that a single-page app adds to it. The site's name,
 * the query and a place on the page say nothing about the form.
 */
function pathOf(address: string | null | undefined): string {
  const [beforeHash, afterHash = ""] = (address ?? "")
    .replace(/^[a-z][a-z\d+.-]*:\/\/[^/?#]*/i, "")
    .split("#");
  const route = /^!?\//.test(afterHash) ? afterHash : "";
  return [beforeHash, route].map((part) => part.replace(/\?.*$/, "")).join(" ");
}
