import * as papa from "papaparse";

/** A cell that starts with one of these runs as a formula in a spreadsheet. */
const FORMULA_TRIGGERS = ["=", "+", "-", "@", "\t", "\r"];

function startsWithTrigger(value: string): boolean {
  return FORMULA_TRIGGERS.some((trigger) => value.startsWith(trigger));
}

function neutralizeCell(value: unknown): unknown {
  // Lists, such as login URIs, are written as text, so check them as text.
  const cell =
    value != null && typeof value === "object" && !(value instanceof Date) ? String(value) : value;
  return typeof cell === "string" && startsWithTrigger(cell) ? `'${cell}` : cell;
}

/** Applied to the whole record, so a column added later cannot be missed. */
function neutralizeRecord<T extends object>(record: T): T {
  return Object.fromEntries(
    Object.entries(record).map(([column, value]) => [column, neutralizeCell(value)]),
  ) as T;
}

/**
 * Writes CSV with every field quoted and formulas escaped. Not for vault exports, where values
 * must not change.
 */
export function toSafeCsv<T extends object>(rows: T[], config?: papa.UnparseConfig): string {
  return papa.unparse(rows.map(neutralizeRecord), { ...config, quotes: true });
}
