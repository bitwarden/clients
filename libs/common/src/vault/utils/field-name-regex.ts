/** Prefixes that restrict a custom field name to one page-field property, as in `id=username`. */
const PROPERTY_PREFIXES = ["id", "name", "label", "placeholder"];

/**
 * Returns the regular expression in a `regex=` custom field name, with or without a property
 * prefix, lowercased as autofill evaluates it.
 */
export function fieldNameRegexPattern(name: string): string | undefined {
  const lowered = name.toLowerCase();
  const prefixed = PROPERTY_PREFIXES.some((prefix) => lowered.startsWith(prefix + "="));
  const unprefixed = prefixed ? lowered.substring(lowered.indexOf("=") + 1) : lowered;
  return unprefixed.startsWith("regex=") ? unprefixed.split("=", 2)[1] : undefined;
}
