import { CipherView } from "../models/view/cipher.view";

/** A `JSON.stringify` replacer that drops `null` values, so they serialize like `undefined`. */
const omitNull = (_key: string, value: unknown) => (value === null ? undefined : value);

/**
 * The view's SDK edit request as JSON, without the revision date. `null` and `undefined` serialize
 * the same, since both mean an absent value.
 */
const serializeEditRequest = (view: CipherView): string =>
  JSON.stringify({ ...view.toSdkUpdateCipherRequest(), revisionDate: undefined }, omitNull);

/**
 * True when two views would send the same SDK edit request, apart from the revision date. Covers
 * every field the SDK sends, new item types included.
 */
export function sameEditRequest(a: CipherView, b: CipherView): boolean {
  return serializeEditRequest(a) === serializeEditRequest(b);
}

/**
 * The plain object {@link sameEditRequest} compares, for tests that need to show which field
 * differs.
 */
export function comparableEditRequest(view: CipherView): unknown {
  return JSON.parse(serializeEditRequest(view));
}
