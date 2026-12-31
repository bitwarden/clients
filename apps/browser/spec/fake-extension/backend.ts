export const Backend = Object.freeze({
  /** Manifest V3. */
  Chrome: "chrome",
  /** Manifest V2. */
  Firefox: "firefox",
} as const);
export type Backend = (typeof Backend)[keyof typeof Backend];

export const MANIFEST_VERSION: Record<Backend, 2 | 3> = {
  [Backend.Chrome]: 3,
  [Backend.Firefox]: 2,
};

/**
 * Whether writing `newValue` over `oldValue` reports a change in `storage.onChanged`.
 *
 *   Chrome: only when the value differs.
 *   https://github.com/chromium/chromium/blob/main/components/value_store/leveldb_value_store.cc (`AddToBatch`)
 *   Firefox: always.
 *   https://github.com/mozilla-firefox/firefox/blob/main/toolkit/components/extensions/ExtensionStorageIDB.sys.mjs (`set`)
 */
export function reportsChange(backend: Backend, oldValue: unknown, newValue: unknown): boolean {
  if (backend === Backend.Firefox) {
    return true;
  }

  return JSON.stringify(oldValue) !== JSON.stringify(newValue);
}
