/**
 * Access coverage view models. Type-only: no Angular runtime and no SDK runtime imports, so
 * the builders and specs stay free of a TestBed.
 *
 * The product rule: a metric is shown only when it is computed over the whole organization, and
 * otherwise not at all. There is no partial figure, no zero stand-in and no "partial data" state.
 * Every figure below is therefore either present and complete, or `null` (hidden). The server says
 * which: a null section, `credentialAccessIncluded: false`, `truncated: true`, or a read that could
 * not be completed within the page cap.
 */

import type { CipherType } from "@bitwarden/common/vault/enums";
import type { CipherViewLike } from "@bitwarden/common/vault/utils/cipher-view-like-utils";

/** Every figure comes from `summary`, so each part is `null` only when the server withheld it. */
export type CoverageData = {
  collections: {
    total: number;
    governed: number;
    ungoverned: number;
    /** Ungoverned collections that a disabled rule lists, so nothing is enforced on them. */
    coveredOnlyByDisabledRule: number;
  } | null;
  rules: {
    total: number;
    enabled: number;
    disabled: number;
    enabledWithoutCollections: number;
  } | null;
  items: { total: number; governed: number; ungoverned: number } | null;
  /** Hidden unless the server read the whole credential-access trail for the window. */
  sensitive: { total: number; ungoverned: number } | null;
};

/** A collection or rule as the gating-gap table shows it: its id, and its name if resolvable. */
export type NamedRef = { id: string; name: string | null };

/**
 * An item reachable through a collection an enabled rule governs and through one it does not.
 * The ungated path bypasses the rule.
 */
export type GatingGapRow = {
  cipherId: string;
  cipherName: string | null;
  /** The item's type, for the glyph shown when it has no favicon. `null` while unresolved. */
  type: CipherType | null;
  /**
   * The viewer's decrypted copy of the item, which the vault icon draws its favicon from. `null`
   * for an item the viewer holds no copy of.
   */
  iconCipher: CipherViewLike | null;
  /** The viewer may edit the item. `false` when unknown, so no edit button is offered. */
  canEdit: boolean;
  gatedCollections: NamedRef[];
  ungatedCollections: NamedRef[];
  rules: NamedRef[];
};

export type GatingGaps = {
  /** From `summary`, equal to the full list's size. */
  count: number;
  /** `null` until the page reads them, and when the list could not be completed. */
  rows: GatingGapRow[] | null;
};

export type GovernanceRange = { start: Date; end: Date };

export type GovernanceSnapshot = {
  organizationId: string;
  generatedAt: string;
  coverage: CoverageData;
  gatingGaps: GatingGaps | null;
};
