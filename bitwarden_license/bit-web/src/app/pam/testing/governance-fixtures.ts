import { CipherType } from "@bitwarden/common/vault/enums";
import type { CipherViewLike } from "@bitwarden/common/vault/utils/cipher-view-like-utils";

import type { GatingGapRow, GovernanceSnapshot, NamedRef } from "../governance/governance";

/** Every fixture is stamped from this instant, so specs and stories never read the clock. */
export const FIXTURE_NOW = new Date("2026-06-30T12:00:00.000Z");

/** The viewer's decrypted copy of a login, which is all the vault icon reads. */
export const loginIconView = (uri: string, subTitle?: string): CipherViewLike =>
  ({
    id: "icon",
    name: "Login",
    subTitle,
    subtitle: subTitle,
    type: { login: { uris: [{ uri }] } },
  }) as unknown as CipherViewLike;

export const gatingGapRows = (): GatingGapRow[] => [
  {
    cipherId: "5d1c3d57-2a52-4a35-8f52-1d0b4c1e7e20",
    cipherName: "Prod DB",
    type: CipherType.Login,
    iconCipher: loginIconView("https://db.example.com", "svc-prod-db"),
    canEdit: true,
    gatedCollections: [{ id: "col-1", name: "Production" }],
    ungatedCollections: [{ id: "col-8", name: "=Shared logins" }],
    rules: [{ id: "rule-1", name: "Production access" }],
  },
  {
    // A viewer who holds none of the names.
    cipherId: "7a2e9a4b-5c3d-4e1f-a8b7-9c0d1e2f3a44",
    cipherName: null,
    type: null,
    iconCipher: null,
    canEdit: false,
    gatedCollections: [{ id: "0b6f8f0e-8d3c-4f5f-9c3e-6a3f2d9a1c11", name: null }],
    ungatedCollections: [{ id: "9c0d1e2f-3a44-4e1f-a8b7-5c3d7a2e9a4b", name: null }],
    rules: [{ id: "c8e4a1d2-3b5f-4a6c-9d7e-0f1a2b3c4d55", name: null }],
  },
];

const folder = (id: string, name: string | null) => ({ id, name });

/** Shared folders used by {@link coverageGapRows}; the last two never resolve to a name. */
const FOLDERS = {
  sandbox: folder("folder-dev-sandbox", "Dev sandbox"),
  scratch: folder("folder-scratchpad", "data scratchpad"),
  general: folder("folder-general", "HR general"),
  legacy: folder("folder-legacy", "Legacy reporting"),
  production: folder("folder-production", "Production"),
  warehouse: folder("folder-warehouse", "Data warehouse"),
  finance: folder("folder-finance", "finance operations"),
  review: folder("0b6f8f0e-8d3c-4f5f-9c3e-6a3f2d9a1c11", null),
  hidden: folder("9c0d1e2f-3a44-4e1f-a8b7-5c3d7a2e9a4b", null),
};

const gapRow = (
  n: number,
  cipherName: string | null,
  ungated: NamedRef[],
  gated: NamedRef[],
): GatingGapRow => ({
  cipherId: `00000000-0000-4000-8000-00000000000${n}`,
  cipherName,
  type: cipherName == null ? null : CipherType.Login,
  iconCipher:
    cipherName == null
      ? null
      : loginIconView(
          `https://app-${n}.example.com`,
          `svc-${cipherName.toLowerCase().replace(/\W+/g, "-")}`,
        ),
  canEdit: cipherName != null,
  gatedCollections: gated,
  ungatedCollections: ungated,
  rules: [{ id: `rule-${n}`, name: n % 4 === 0 ? null : `Rule ${n}` }],
});

/**
 * Nine gating-gap rows for the coverage view: one to three reachable folders, one to two
 * protected folders, mixed-case names, and some names that did not resolve.
 */
export const coverageGapRows = (): GatingGapRow[] => [
  gapRow(1, "Root rotator", [FOLDERS.sandbox, FOLDERS.legacy], [FOLDERS.production]),
  gapRow(2, "etl service account", [FOLDERS.scratch], [FOLDERS.warehouse]),
  gapRow(3, "Directory admin", [FOLDERS.general, FOLDERS.legacy], [FOLDERS.review]),
  gapRow(
    4,
    "Database admin account",
    [FOLDERS.legacy, FOLDERS.general, FOLDERS.scratch],
    [FOLDERS.finance, FOLDERS.warehouse],
  ),
  gapRow(5, "CRM integration user", [FOLDERS.sandbox], [FOLDERS.finance]),
  gapRow(6, "Log forwarder", [FOLDERS.legacy], [FOLDERS.production]),
  gapRow(7, null, [FOLDERS.scratch, FOLDERS.legacy], [FOLDERS.warehouse]),
  gapRow(8, "Network appliance admin", [FOLDERS.sandbox, FOLDERS.general], [FOLDERS.review]),
  gapRow(9, "key vault rotator", [FOLDERS.hidden, FOLDERS.sandbox], [FOLDERS.production]),
];

/**
 * Everything shown: every metric is complete, and the two Coverage-tab lists are loaded. Other
 * fixtures start from this one and hide metrics.
 */
export function snapshot(overrides: Partial<GovernanceSnapshot> = {}): GovernanceSnapshot {
  return {
    organizationId: "org-1",
    generatedAt: FIXTURE_NOW.toISOString(),
    coverage: {
      collections: { total: 10, governed: 6, ungoverned: 4, coveredOnlyByDisabledRule: 1 },
      items: { total: 120, governed: 90, ungoverned: 30 },
      rules: { total: 5, enabled: 4, disabled: 1, enabledWithoutCollections: 0 },
      sensitive: { total: 8, ungoverned: 3 },
    },
    gatingGaps: { count: 2, rows: gatingGapRows() },
    ...overrides,
  };
}

/** A viewer for whom nothing could be computed. */
export function allHiddenSnapshot(): GovernanceSnapshot {
  return snapshot({
    coverage: { collections: null, rules: null, items: null, sensitive: null },
    gatingGaps: null,
  });
}

/** Nine items bypass a rule: the coverage view with a populated table. */
export const coverageGapsSnapshot = (): GovernanceSnapshot =>
  snapshot({ gatingGaps: { count: 9, rows: coverageGapRows() } });

/** No access rule exists, so there is nothing to cover yet. */
export const noRulesSnapshot = (): GovernanceSnapshot => {
  const base = snapshot();
  return snapshot({
    coverage: {
      ...base.coverage,
      rules: { total: 0, enabled: 0, disabled: 0, enabledWithoutCollections: 0 },
    },
    gatingGaps: { count: 0, rows: [] },
  });
};

/** The gating-gap list could not be completed, so its rows are unavailable. */
export const gatingGapsUnavailableSnapshot = (): GovernanceSnapshot =>
  snapshot({ gatingGaps: { count: 2, rows: null } });
