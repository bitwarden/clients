/** Prefixes that restrict a custom field name to one page-field property, as in `id=username`. */
const PROPERTY_PREFIXES = ["id", "name", "label", "placeholder"];

const REGEX_PREFIX = "regex=";

/**
 * Returns the regular expression in a `regex=` custom field name, with or without a property
 * prefix. Its case is kept, since escapes such as `\D` and `\d` differ only by case.
 */
export function fieldNameRegexPattern(name: string): string | undefined {
  const lowered = name.toLowerCase();
  const prefixed = PROPERTY_PREFIXES.some((prefix) => lowered.startsWith(prefix + "="));
  const start = prefixed ? lowered.indexOf("=") + 1 : 0;
  return lowered.startsWith(REGEX_PREFIX, start)
    ? name.substring(start + REGEX_PREFIX.length)
    : undefined;
}

/** Lowercases a custom field name for matching, except for its `regex=` pattern. */
export function normalizedFieldName(name: string): string {
  const pattern = fieldNameRegexPattern(name);
  if (pattern === undefined) {
    return name.toLowerCase();
  }
  return name.substring(0, name.length - pattern.length).toLowerCase() + pattern;
}

/** Returns the pattern of a field name that starts with `regex=`, after any property prefix is removed. */
export function unprefixedRegexPattern(name: string): string | undefined {
  return name.startsWith(REGEX_PREFIX) ? name.substring(REGEX_PREFIX.length) : undefined;
}
