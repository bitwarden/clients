import { RegexValidationError } from "@bitwarden/common/vault/utils/bounded-regex-matcher";

/** i18n keys for why a regular expression can't be saved. */
const regexErrorMessageKeys: Partial<Record<RegexValidationError, string>> = {
  PatternTooLong: "uriRegexTooLong",
  PatternTooComplex: "uriRegexTooComplex",
  UnsupportedBackreference: "uriRegexBackreference",
  UnsupportedLookaround: "uriRegexLookaround",
};

/** i18n keys for why an already-saved regular expression won't be used for autofill. */
const savedRegexWarningKeys: Partial<Record<RegexValidationError, string>> = {
  PatternTooLong: "uriRegexSavedTooLong",
  PatternTooComplex: "uriRegexSavedTooComplex",
  UnsupportedBackreference: "uriRegexSavedBackreference",
  UnsupportedLookaround: "uriRegexSavedLookaround",
};

/** Returns the i18n key explaining why a new or edited regular expression can't be saved. */
export function regexErrorMessageKey(error: RegexValidationError): string {
  return regexErrorMessageKeys[error] ?? "uriRegexInvalid";
}

/** Returns the i18n key explaining why a saved regular expression won't be used for autofill. */
export function savedRegexWarningKey(error: RegexValidationError): string {
  return savedRegexWarningKeys[error] ?? "uriRegexSavedInvalid";
}
