import type AutofillField from "../models/autofill-field";
import type AutofillForm from "../models/autofill-form";
import type AutofillPageDetails from "../models/autofill-page-details";

import { FieldRole, FieldSignal, FieldSignals, FormSignal, FormSignals } from "./types";
import {
  CurrentPasswordWords,
  FormTopic,
  FormVocabulary,
  RoleVocabulary,
  Vocabulary,
} from "./vocabulary";

/** The fields that share a form, or all fields of a frame that are outside any form. */
export type FieldGroup = {
  form?: AutofillForm;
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
/** A word this short turns up by chance where a text falls apart into pieces, as an id does. */
const ShortWord = 3;
/** A group with more text fields than this has "many". */
const ManyTextFields = 4;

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

/**
 * Splits text into lowercase words. Punctuation, camel case and the step from letters to digits
 * separate words. Accents are dropped, so "ändern" and "andern" are the same.
 */
export function toWords(text: string): string[] {
  const spaced = text
    .replace(/([\p{Ll}\d])(\p{Lu})/gu, "$1 $2")
    .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, "$1 $2")
    .replace(/(\p{L})(\d)/gu, "$1 $2")
    .replace(/(\d)(\p{L})/gu, "$1 $2");
  return (
    spaced
      .toLowerCase()
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .replace(/ß/g, "ss")
      .match(/[\p{L}\d]+/gu) ?? []
  );
}

/** The longest phrase found for each name, written without spaces. */
type Matches<Name> = Map<Name, string>;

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

  return (texts: readonly unknown[]): Matches<Name> => {
    const matches: Matches<Name> = new Map();
    const add = (name: Name, phrase: string) => {
      if (phrase.length > (matches.get(name)?.length ?? 0)) {
        matches.set(name, phrase);
      }
    };

    for (const text of texts) {
      // Collected page details are not always what their type says.
      if (typeof text !== "string" || !text) {
        continue;
      }
      const words = toWords(text).slice(0, MaxWords);
      for (let start = 0; start < words.length; start++) {
        namesOfShortWord.get(words[start])?.forEach((name) => add(name, words[start]));
        let joined = "";
        for (let end = start; end < words.length && joined.length < longestPhrase; end++) {
          joined += words[end];
          namesOfPhrase.get(joined)?.forEach((name) => add(name, joined));
        }
        for (const [word, name] of insideWords) {
          if (words[start].includes(word)) {
            add(name, word);
          }
        }
      }
    }
    return matches;
  };
}

const findRoles = createFinder(Vocabulary);
const findTopics = createFinder(FormVocabulary);

/** Written without spaces, as the finder returns them. */
const currentPasswordPhrases: ReadonlySet<string> = new Set(
  CurrentPasswordWords.map((phrase) => toWords(phrase).join("")),
);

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
  const ownLabels = findRoles([field["label-tag"], field["label-aria"], field["label-data"]]);
  const hasOwnLabel = !!(field["label-tag"] || field["label-aria"] || field["label-data"]);
  // Text around a field may belong to another one, so it counts only without a real label.
  const label = hasOwnLabel ? ownLabels : findRoles([field["label-left"], field["label-top"]]);
  const nameOrId = findRoles([field.htmlName, field.htmlID, field["data-stripe"]]);
  const placeholderOrTitle = findRoles([field.placeholder, field.title]);

  return evidenceFrom(
    { label, nameOrId, placeholderOrTitle },
    rolesOfAutocomplete(field.autoCompleteType),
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

/**
 * Takes "number" on its own for no card number. It counts beside a card field only: elsewhere it is
 * part of an order number or a number of guests.
 */
function withoutLoneNumber(evidence: FieldEvidence): FieldEvidence {
  const strip = (matches: Matches<FieldRole>): Matches<FieldRole> =>
    new Map([...matches].filter(([role, phrase]) => role !== "cardNumber" || phrase !== "number"));

  return evidenceFrom(
    {
      label: strip(evidence.label),
      nameOrId: strip(evidence.nameOrId),
      placeholderOrTitle: strip(evidence.placeholderOrTitle),
    },
    evidence.autocomplete,
  );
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

function rolesOfAutocomplete(autocomplete: unknown): Set<FieldRole> {
  const roles = new Set<FieldRole>();
  if (typeof autocomplete === "string") {
    for (const token of autocomplete.toLowerCase().split(/\s+/)) {
      const role = roleOfAutocomplete.get(token);
      if (role) {
        roles.add(role);
      }
    }
  }
  return roles;
}

/** Splits a frame's fields into groups, in page order. */
export function groupFields({ fields, forms }: AutofillPageDetails): FieldGroup[] {
  const fieldsByForm = new Map<string | null, AutofillField[]>();
  for (const field of fields) {
    const key = field.form || null;
    const group = fieldsByForm.get(key);
    if (group) {
      group.push(field);
    } else {
      fieldsByForm.set(key, [field]);
    }
  }
  return [...fieldsByForm].map(([key, grouped]) => ({
    form: key == null ? undefined : forms?.[key],
    fields: grouped,
  }));
}

/** Reads the evidence for every field of a group and for the group as a whole. */
export function extractSignals({ form, fields }: FieldGroup): GroupSignals {
  const read = fields.map((field) => [field, readField(field)] as const);
  const hasCardFields = read.some(([, found]) => plainlyNamesCard(found));
  const evidence = new Map(
    hasCardFields ? read : read.map(([field, found]) => [field, withoutLoneNumber(found)]),
  );
  const cardNumberNearby =
    hasCardFields && read.some(([, { named }]) => isOnly(named, "cardNumber"));

  const rolesBySignal = new Map<AutofillField, RolesBySignal>();
  for (const [field, found] of evidence) {
    rolesBySignal.set(field, {
      [FieldSignals.PasswordType]: field.type === "password" ? passwordRoles : noRoles,
      [FieldSignals.Autocomplete]: found.autocomplete,
      [FieldSignals.CardNumberNearby]: cardNumberNearby ? cardRolesOf(found) : noRoles,
      [FieldSignals.Label]: new Set(found.label.keys()),
      [FieldSignals.NameOrId]: new Set(found.nameOrId.keys()),
      [FieldSignals.InputType]: rolesOfInputType(field.type),
      [FieldSignals.PlaceholderOrTitle]: new Set(found.placeholderOrTitle.keys()),
      [FieldSignals.LongestMatch]: found.longestMatch,
    });
  }

  return {
    fields: rolesBySignal,
    form: new Set([
      ...signalsFromFields(evidence, hasCardFields),
      ...(form ? signalsFromWords(form) : []),
    ]),
  };
}

function rolesOfInputType(type: string | undefined): ReadonlySet<FieldRole> {
  return type === "email" ? emailRoles : type === "tel" ? phoneRoles : noRoles;
}

/**
 * The card roles that a field's own words or `autocomplete` speak for. A card form also asks for
 * things that are not on the card, so its other fields gain nothing from the card number.
 */
function cardRolesOf(found: FieldEvidence): ReadonlySet<FieldRole> {
  const roles = [
    ...found.label.keys(),
    ...found.nameOrId.keys(),
    ...found.placeholderOrTitle.keys(),
    ...found.autocomplete,
  ];
  return new Set(roles.filter((role) => cardRoles.has(role)));
}

/**
 * True for a field that can only be a card field. "Number" on its own is not enough: it may as
 * well be a customer number.
 */
function plainlyNamesCard({
  named,
  label,
  nameOrId,
  placeholderOrTitle,
  autocomplete,
}: FieldEvidence) {
  if (!named.size || ![...named].every((role) => cardRoles.has(role))) {
    return false;
  }
  if (!isOnly(named, "cardNumber") || autocomplete.has("cardNumber")) {
    return true;
  }
  return [label, nameOrId, placeholderOrTitle].some((matches) => {
    const phrase = matches.get("cardNumber");
    return phrase != null && phrase !== "number";
  });
}

function namesCurrentPassword({ label, nameOrId, placeholderOrTitle }: FieldEvidence): boolean {
  return [label, nameOrId, placeholderOrTitle].some((matches) => {
    const phrase = matches.get("password");
    return phrase != null && currentPasswordPhrases.has(phrase);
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
  const passwords = fields.filter(({ type }) => type === "password").length;
  const textFields = fields.filter(isTextInput);
  const names = (roles: ReadonlySet<FieldRole>) =>
    all.some(({ named }) => [...named].some((role) => roles.has(role)));
  const declares = (role: FieldRole) => all.some(({ autocomplete }) => autocomplete.has(role));
  const isEmail = (field: AutofillField) =>
    field.type === "email" || !!evidence.get(field)?.named.has("email");

  const present: Partial<Record<FormSignal, boolean>> = {
    [FormSignals.NoPassword]: passwords === 0,
    [FormSignals.OnePassword]: passwords === 1,
    [FormSignals.SeveralPasswords]: passwords > 1,
    [FormSignals.SingleTextField]: textFields.length === 1,
    [FormSignals.ManyTextFields]: textFields.length > ManyTextFields,
    [FormSignals.HasUsernameField]: textFields.some((f) => evidence.get(f)?.named.has("username")),
    [FormSignals.HasCodeField]: !hasCardFields && all.some(({ named }) => named.has("oneTimeCode")),
    [FormSignals.HasLoneEmail]:
      passwords === 0 && textFields.length === 1 && isEmail(textFields[0]),
    [FormSignals.HasNameFields]: names(nameRoles),
    [FormSignals.HasAddressFields]: names(addressRoles),
    [FormSignals.HasCardFields]: hasCardFields,
    [FormSignals.HasSearchField]: all.some(({ named }) => isOnly(named, "searchTerm")),
    [FormSignals.HasTextArea]: fields.some(
      (f) => f.type === "textarea" || f.tagName === "textarea",
    ),
    [FormSignals.DeclaresNewPassword]: declares("newPassword"),
    [FormSignals.DeclaresCurrentPassword]: declares("password") || all.some(namesCurrentPassword),
  };
  return Object.values(FormSignals).filter((signal) => present[signal]);
}

function isTextInput({ tagName, type }: AutofillField): boolean {
  return (tagName ?? "input") === "input" && (!type || textInputTypes.has(type));
}

function signalsFromWords(form: AutofillForm): FormSignal[] {
  const inForm = findTopics([form.htmlID, form.htmlName, form.htmlClass, pathOf(form.htmlAction)]);
  // Headings are ordered closest first. A nearer one says more than one further away.
  const inHeading =
    form.htmlAncestorHeadings
      ?.map((heading) => findTopics([heading]))
      .find((topics) => topics.size > 0) ?? new Map<FormTopic, string>();

  return [
    ...[...inForm.keys()].map((topic) => `${topic}WordsInForm` as const),
    ...[...inHeading.keys()].map((topic) => `${topic}WordsInHeading` as const),
  ];
}

/** The path of a form's action. The site's name and the query say nothing about the form. */
function pathOf(action: string | null | undefined): string | undefined {
  return action?.replace(/^[a-z][a-z\d+.-]*:\/\/[^/?#]*/i, "").replace(/[?#].*$/, "");
}
