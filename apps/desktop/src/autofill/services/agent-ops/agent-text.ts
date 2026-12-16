const MAX_NAME_LENGTH = 100;

/**
 * Makes a vault string safe to hand to an agent as data. Control, format, private-use,
 * unassigned and unpaired surrogate characters and variation selectors are removed, because bidi overrides and zero-width characters can disguise what a name says, and
 * line breaks can pose as the end of a tool result. Tabs and line breaks become spaces so words
 * stay apart. The result is cut to a fixed length by code point.
 */
export function sanitizeAgentText(value: string | null | undefined): string {
  if (value == null) {
    return "";
  }
  const cleaned = stripUnsafeText(value);
  const points = Array.from(cleaned);
  return points.length > MAX_NAME_LENGTH ? points.slice(0, MAX_NAME_LENGTH).join("") : cleaned;
}

const UNSAFE_CLASS =
  "[\\p{Cc}\\p{Cf}\\p{Co}\\p{Cn}\\p{Cs}\\p{Variation_Selector}\\p{Default_Ignorable_Code_Point}\\u2800]";
const PICTOGRAPH = "\\p{Extended_Pictographic}(?:\\p{Emoji_Modifier}|\\ufe0f)?";
const LEGITIMATE_JOINERS =
  `(?:${PICTOGRAPH}(?:\\u200d${PICTOGRAPH})+|${PICTOGRAPH}|[0-9#*]\\ufe0f?\\u20e3)` +
  "|(?<=[\\p{L}\\p{M}])\\u200c(?=\\p{L})";
const UNSAFE_OR_LEGITIMATE = new RegExp(`(${LEGITIMATE_JOINERS})|${UNSAFE_CLASS}`, "gu");
const SPACE_LIKE = /[\t\n\r\u2028\u2029\p{Zs}]/gu;

function removeUnsafe(value: string): string {
  return value.replace(UNSAFE_OR_LEGITIMATE, (match, legitimate) => (legitimate ? match : ""));
}

/**
 * The one definition of unsafe text, shared by the argument validators and the approval dialogs
 * so both agree on what is removed. Whitespace of any kind becomes a plain space; control,
 * format, private-use, unassigned, surrogate, default-ignorable and braille-blank characters are
 * removed. Zero-width joiners and emoji variation selectors survive only inside real emoji
 * sequences and keycaps, and a zero-width non-joiner only between letters.
 */
export function stripUnsafeText(value: string): string {
  return removeUnsafe(value.replace(SPACE_LIKE, " ")).trim();
}

/**
 * True when a masked value (notes, passwords, hidden fields, Send text) holds characters the
 * reveal view would strip. Line breaks, tabs and no-break spaces are allowed there.
 */
export function hasUnsafeMaskedText(value: string): boolean {
  const rest = value.replace(/[\t\n\r\u00a0]/g, "");
  return removeUnsafe(rest).length !== rest.length || /(?! )[\p{Zs}\u2028\u2029]/u.test(rest);
}

/**
 * Shows unsafe characters, including non-ASCII spaces, as visible `⟨U+XXXX⟩` escapes instead of
 * removing them, for text that must be shown exactly as it will be used.
 */
export function escapeUnsafeText(value: string): string {
  const escape = (c: string) =>
    `⟨U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}⟩`;
  return value
    .replace(UNSAFE_OR_LEGITIMATE, (match, legitimate) => (legitimate ? match : escape(match)))
    .replace(/[\u2028\u2029]|(?! )\p{Zs}/gu, escape);
}
