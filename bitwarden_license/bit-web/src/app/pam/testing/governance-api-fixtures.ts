/**
 * Raw JSON as the governance API sends it (camelCase, `object` first), taken from the contract's
 * examples. Specs parse these through the real response classes.
 */
type Json = Record<string, unknown>;

export function summaryJson(overrides: Json = {}): Json {
  return {
    object: "governanceSummary",
    generatedAt: "2026-11-03T12:00:00Z",
    window: { start: "2026-10-04T12:00:00Z", end: "2026-11-03T12:00:00Z" },
    collections: { total: 42, governed: 30, ungoverned: 12, coveredOnlyByDisabledRule: 3 },
    items: {
      total: 900,
      governed: 700,
      ungoverned: 200,
      sensitive: 40,
      sensitiveAndUngoverned: 6,
      credentialAccessIncluded: true,
    },
    rules: { total: 5, enabled: 4, disabled: 1, enabledWithoutCollections: 1 },
    gatingGaps: { count: 7 },
    leases: { active: 11, endingSoon: 2, endingSoonThresholdSeconds: 300 },
    approvals: {
      pending: 4,
      overdue: 1,
      oldestPendingAt: "2026-11-01T08:30:00Z",
      overdueAfterSeconds: 86400,
    },
    rotation: {
      configs: 10,
      active: 5,
      rotating: 1,
      paused: 2,
      awaitingManualRotation: 1,
      overdue: 3,
      neverRotated: 4,
    },
    ruleChanges: { created: 2, updated: 3, deleted: 1, truncated: false },
    ...overrides,
  };
}

export const coveragePageJson = (
  data: Json[],
  continuationToken: string | null = null,
  extra: Json = {},
): Json => ({
  object: "list",
  data,
  continuationToken,
  totalCount: data.length,
  credentialAccessIncluded: true,
  ...extra,
});

export const coverageRowJson = (collectionId: string, overrides: Json = {}): Json => ({
  object: "governanceCollectionCoverage",
  collectionId,
  itemCount: 12,
  governed: false,
  coveredOnlyByDisabledRule: false,
  sensitiveItemCount: 3,
  ...overrides,
});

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

export const activityJson = (): Json => ({
  object: "governanceActivity",
  bucket: "day",
  window: { start: "2026-11-01T12:00:00Z", end: "2026-11-03T12:00:00Z" },
  data: [
    { date: "2026-11-01", requested: 3, approved: 2, denied: 1, expired: 0, canceled: 1 },
    { date: "2026-11-02", requested: 0, approved: 0, denied: 0, expired: 0, canceled: 0 },
    { date: "2026-11-03", requested: 5, approved: 4, denied: 0, expired: 1, canceled: 0 },
  ],
});

export const ruleChangeJson = (kind: string, date: string, ruleId = "rule-1"): Json => ({
  object: "governanceRuleChange",
  ruleId,
  kind,
  date,
});

export const ruleChangesPageJson = (
  data: Json[],
  continuationToken: string | null = null,
  truncated = false,
): Json => ({
  object: "list",
  data,
  continuationToken,
  totalCount: data.length,
  truncated,
});
