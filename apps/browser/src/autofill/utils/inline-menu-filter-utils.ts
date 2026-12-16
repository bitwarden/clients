import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";

/**
 * The minimum number of characters, after trimming, an entered value must have before it
 * filters the inline menu ciphers. Shorter values show the unfiltered ciphers.
 */
export const INLINE_MENU_FILTER_MINIMUM_CHARACTERS = 3;

/**
 * The minimum number of ciphers shown in the inline menu before entered values filter them.
 * Filtering a single cipher cannot narrow the list in a useful way.
 */
export const INLINE_MENU_FILTER_MINIMUM_CIPHERS = 2;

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
 * login username or name starts with the value. Never adds entries.
 *
 * @param inlineMenuCipherEntries - The page-matched inline menu cipher entries, keyed by inline menu cipher id.
 * @param enteredValue - The value entered in the focused field.
 * @param locale - The locale used to lowercase the entered and cipher values.
 * @returns The matching entries, or `undefined` when no filter applies: there are fewer than
 * {@link INLINE_MENU_FILTER_MINIMUM_CIPHERS} entries, or the trimmed entered value has fewer
 * than {@link INLINE_MENU_FILTER_MINIMUM_CHARACTERS} characters.
 */
export function filterInlineMenuCiphersByEnteredValue(
  inlineMenuCipherEntries: [string, CipherView][],
  enteredValue: string,
  locale?: string,
): [string, CipherView][] | undefined {
  if (inlineMenuCipherEntries.length < INLINE_MENU_FILTER_MINIMUM_CIPHERS) {
    return undefined;
  }

  const normalizedEnteredValue = normalizeForMatching(enteredValue, locale);
  // Counts code points rather than UTF-16 code units, so a character outside the
  // Basic Multilingual Plane (such as an emoji) counts as one character.
  if (Array.from(normalizedEnteredValue).length < INLINE_MENU_FILTER_MINIMUM_CHARACTERS) {
    return undefined;
  }

  const valueMatches = (cipherValue: string | undefined) =>
    !!cipherValue && normalizeForMatching(cipherValue, locale).startsWith(normalizedEnteredValue);

  return inlineMenuCipherEntries.filter(
    ([, cipher]) => valueMatches(cipher.login?.username) || valueMatches(cipher.name),
  );
}
