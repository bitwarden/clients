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

/** {@link sanitizeAgentText} without the length cut, for text that must be shown whole. */
export function stripUnsafeText(value: string): string {
  return value
    .replace(/[\t\n\r\u2028\u2029]/g, " ")
    .replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Cs}\p{Variation_Selector}]/gu, "")
    .trim();
}
