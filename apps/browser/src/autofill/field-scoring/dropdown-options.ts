import type AutofillField from "../models/autofill-field";
import { IdentityAutoFillConstants } from "../services/autofill-constants";

import { FieldRole } from "./types";
import { toWords } from "./words";

/** A dropdown with fewer options is not judged: it may only be filled once the page is in use. */
const FewestOptions = 5;
/** Lists often start with a "Select" and end with an "Other". */
const OptionsBesides = 2;

const monthRoles: ReadonlySet<FieldRole> = new Set<FieldRole>([
  "cardExpirationMonth",
  "birthdateMonth",
]);
const yearRoles: ReadonlySet<FieldRole> = new Set<FieldRole>([
  "cardExpirationYear",
  "birthdateYear",
]);
const noRoles: ReadonlySet<FieldRole> = new Set<FieldRole>();

const monthNames = [
  "jan",
  "feb",
  "mar",
  "apr",
  "may",
  "jun",
  "jul",
  "aug",
  "sep",
  "oct",
  "nov",
  "dec",
];

type Option = { text: string; value: string };

/** The roles that a dropdown's options fit. They fit a year of birth as well as one of expiry. */
export function rolesOfOptions(field: AutofillField): ReadonlySet<FieldRole> {
  const options = readOptions(field);
  if (options.length < FewestOptions) {
    return noRoles;
  }
  const months = new Set(options.map(monthOf).filter((month) => month != null));
  if (months.size === 12 && options.length <= 12 + OptionsBesides) {
    return monthRoles;
  }
  const years = options.filter(({ text, value }) => isYear(text) || isYear(value));
  return years.length >= options.length - OptionsBesides && years.length >= FewestOptions
    ? yearRoles
    : noRoles;
}

/**
 * True for a dropdown that has options, of which more than half are no countries. Judged by their
 * names: pickers for a language or a market use the codes of countries as well.
 */
export function listsOtherThanCountries(field: AutofillField): boolean {
  const options = readOptions(field);
  if (options.length < FewestOptions) {
    return false;
  }
  const names = options.map(({ text }) => toName(text));
  return !countryNameLanguages.some((language) => {
    const countries = countryNamesIn(language);
    return names.filter((name) => countries.has(name)).length >= names.length / 2;
  });
}

function readOptions({ selectInfo }: AutofillField): Option[] {
  // Collected page details are not always what their type says.
  const options: unknown = selectInfo?.options;
  return Array.isArray(options)
    ? options.filter(Array.isArray).map(([text, value]: unknown[]) => ({
        text: typeof text === "string" ? text : "",
        value: typeof value === "string" ? value : "",
      }))
    : [];
}

/** The number of the month an option stands for: "3", "03", "mar", "march" or "03march". */
function monthOf({ text, value }: Option): number | undefined {
  const number = [text, value, /^(\d{1,2})\p{L}/u.exec(text)?.[1]]
    .filter((digits) => digits != null && /^\d{1,2}$/.test(digits))
    .map(Number)
    .find((month) => month >= 1 && month <= 12);
  const named = monthNames.findIndex((name) => text.startsWith(name)) + 1;
  return number ?? (named || undefined);
}

function isYear(text: string): boolean {
  return /^(19|20)\d\d$/.test(text);
}

/**
 * Languages to look for the names of countries in. The most likely come first, because the names
 * of a language are only put together when no earlier one fits.
 */
const countryNameLanguages: readonly string[] = [
  ...["en", "de", "fr", "es", "it", "pt", "nl", "pl", "sv", "da", "nb", "fi", "cs", "sk", "hu"],
  ...["ro", "bg", "hr", "sl", "sr", "el", "tr", "uk", "ru", "lt", "lv", "et", "ca", "ja", "ko"],
  ...["zh-Hans", "zh-Hant", "ar", "he", "fa", "hi", "th", "vi", "id"],
];
const countryNames = new Map<string, ReadonlySet<string>>();

function countryNamesIn(language: string): ReadonlySet<string> {
  let names = countryNames.get(language);
  if (!names) {
    const { IsoCountries } = IdentityAutoFillConstants;
    const displayNames = new Intl.DisplayNames([language], { type: "region" });
    names = new Set([
      ...Object.values(IsoCountries).map((code) => toName(displayNames.of(code) ?? code)),
      // The names that autofill knows are English.
      ...(language === "en" ? Object.keys(IsoCountries).map(toName) : []),
    ]);
    countryNames.set(language, names);
  }
  return names;
}

function toName(text: string): string {
  return toWords(text).join("");
}
