/**
 * Raw JSON as the governance API sends it (camelCase, `object` first), taken from the contract's
 * examples. Specs parse these through the real response classes.
 */
type Json = Record<string, unknown>;

export const gapRowJson = (cipherId: string, overrides: Json = {}): Json => ({
  object: "governanceGatingGap",
  cipherId,
  gatedCollectionIds: ["0b6f8f0e-8d3c-4f5f-9c3e-6a3f2d9a1c11"],
  ungatedCollectionIds: ["7a2e9a4b-5c3d-4e1f-a8b7-9c0d1e2f3a44"],
  gatingRuleIds: ["c8e4a1d2-3b5f-4a6c-9d7e-0f1a2b3c4d55"],
  ...overrides,
});

/** `totalCount` is the size of the whole list, so a page of a longer list must pass it. */
export const gapsPageJson = (
  data: Json[],
  continuationToken: string | null = null,
  totalCount = data.length,
): Json => ({
  object: "list",
  data,
  continuationToken,
  totalCount,
});
