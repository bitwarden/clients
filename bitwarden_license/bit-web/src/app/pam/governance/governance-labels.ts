/** The first group of a uuid: enough to tell two unnamed rows apart, and stable across reloads. */
export function shortId(id: string): string {
  return id.slice(0, 8);
}
