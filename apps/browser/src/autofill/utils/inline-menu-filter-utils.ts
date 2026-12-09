import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";

/**
 * The minimum number of characters, after trimming, an entered value must have before it
 * filters the inline menu ciphers. Shorter values show the unfiltered ciphers.
 */
export const INLINE_MENU_FILTER_MINIMUM_CHARACTERS = 3;

/**
 * Trims and lowercases a value with the given locale so entered values and cipher
 * values are compared consistently.
 *
 * @param value - The value to normalize.
 * @param locale - The locale to lowercase with.
 */
function normalizeForMatching(value: string, locale?: string): string {
  return value.trim().toLocaleLowerCase(locale);
}

/**
 * Narrows inline menu cipher entries by a value the user entered. Returns the entries whose
 * login username starts with the value or, when no username matches, the entries whose name
 * starts with it. Never adds entries.
 *
 * @param inlineMenuCipherEntries - The page-matched inline menu cipher entries, keyed by inline menu cipher id.
 * @param enteredValue - The value entered in the focused field.
 * @param locale - The locale used to lowercase the entered and cipher values.
 * @returns The matching entries, or `undefined` when the trimmed entered value has fewer than
 * {@link INLINE_MENU_FILTER_MINIMUM_CHARACTERS} characters and no filter applies.
 */
export function filterInlineMenuCiphersByEnteredValue(
  inlineMenuCipherEntries: [string, CipherView][],
  enteredValue: string,
  locale?: string,
): [string, CipherView][] | undefined {
  const normalizedEnteredValue = normalizeForMatching(enteredValue, locale);
  // Counts code points rather than UTF-16 code units, so a character outside the
  // Basic Multilingual Plane (such as an emoji) counts as one character.
  if (Array.from(normalizedEnteredValue).length < INLINE_MENU_FILTER_MINIMUM_CHARACTERS) {
    return undefined;
  }

  const valueMatches = (cipherValue: string | undefined) =>
    !!cipherValue && normalizeForMatching(cipherValue, locale).startsWith(normalizedEnteredValue);

  const usernameMatches = inlineMenuCipherEntries.filter(([, cipher]) =>
    valueMatches(cipher.login?.username),
  );
  if (usernameMatches.length) {
    return usernameMatches;
  }

  return inlineMenuCipherEntries.filter(([, cipher]) => valueMatches(cipher.name));
}
