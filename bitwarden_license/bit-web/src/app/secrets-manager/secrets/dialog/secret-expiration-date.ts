/** The quick choices offered for a secret's expiration, in days from today. */
export const SECRET_EXPIRATION_PRESET_DAYS: readonly number[] = [30, 60, 90, 180, 365];

/**
 * Returns the date `days` days after `from`, as a UTC date string for the server.
 * The time of day stays the same in the user's own time zone.
 */
export function expirationFromPreset(days: number, from: Date = new Date()): string {
  const date = new Date(from);
  date.setDate(date.getDate() + days);
  return date.toISOString();
}

/**
 * Turns a UTC date string from the server into the text a date and time input expects,
 * in the user's own time zone and on a 24-hour clock (for example "2027-03-01T15:30").
 * Returns an empty string when there is no usable date.
 */
export function toLocalInputValue(utcDate: string | null | undefined): string {
  if (!utcDate) {
    return "";
  }
  const date = new Date(utcDate);
  if (isNaN(date.getTime())) {
    return "";
  }
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
}

/**
 * Turns the text of a date and time input (the user's own time zone) into a UTC date
 * string for the server. Returns null when the text is empty or not a date.
 */
export function fromLocalInputValue(localValue: string | null | undefined): string | null {
  if (!localValue) {
    return null;
  }
  const date = new Date(localValue);
  return isNaN(date.getTime()) ? null : date.toISOString();
}
