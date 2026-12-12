import type { GatingGapRow, GovernanceSnapshot } from "./governance";
import type {
  GovernanceGatingGapResponse,
  GovernancePageResponse,
  GovernanceSummaryResponse,
} from "./responses/governance.response";

export type SnapshotInputs = {
  organizationId: string;
  summary: GovernanceSummaryResponse;
};

/**
 * The snapshot from the server's summary, one metric at a time, each complete or `null`:
 *
 * - `sensitive`: only with `credentialAccessIncluded`; otherwise the figure is understated.
 *
 * Names are never in the response, so every row leaves with `null` names for the page service to
 * resolve locally.
 */
export function buildSnapshot(inputs: SnapshotInputs): GovernanceSnapshot {
  const { summary } = inputs;
  return {
    organizationId: inputs.organizationId,
    generatedAt: summary.generatedAt,
    coverage: {
      collections: { ...summary.collections },
      rules: { ...summary.rules },
      items: {
        total: summary.items.total,
        governed: summary.items.governed,
        ungoverned: summary.items.ungoverned,
      },
      sensitive: summary.items.credentialAccessIncluded
        ? {
            total: summary.items.sensitive,
            ungoverned: summary.items.sensitiveAndUngoverned,
          }
        : null,
    },
    gatingGaps: { count: summary.gatingGaps.count, rows: null },
  };
}

/** Items with a gating gap, in the server's order, with every name left for local resolution. */
export function buildGatingGapRows(
  pages: readonly Pick<GovernancePageResponse<GovernanceGatingGapResponse>, "data">[],
): GatingGapRow[] {
  const refs = (ids: readonly string[]) => ids.map((id) => ({ id, name: null as string | null }));
  return pages.flatMap((page) =>
    page.data.map((gap): GatingGapRow => ({
      cipherId: gap.cipherId,
      cipherName: null,
      type: null,
      iconCipher: null,
      canEdit: false,
      gatedCollections: refs(gap.gatedCollectionIds),
      ungatedCollections: refs(gap.ungatedCollectionIds),
      rules: refs(gap.gatingRuleIds),
    })),
  );
}
