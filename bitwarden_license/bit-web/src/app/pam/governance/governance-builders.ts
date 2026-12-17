import type { GatingGapRow } from "./governance";
import type {
  GovernanceGatingGapResponse,
  GovernancePageResponse,
} from "./responses/governance.response";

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
