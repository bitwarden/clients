import { BaseResponse } from "@bitwarden/common/models/response/base.response";

/**
 * The wire shapes of `organizations/{orgId}/pam/governance/*`. Ids and numbers only: the server
 * never returns a collection, item or rule name, so names are resolved locally.
 */

const num = (value: unknown): number => (typeof value === "number" ? value : 0);

/** Reads one nested object with the same casing tolerance as the top level. */
class Section extends BaseResponse {
  value(name: string): unknown {
    return this.getResponseProperty(name);
  }

  n(name: string): number {
    return num(this.getResponseProperty(name));
  }
}

export class GovernanceWindowResponse extends BaseResponse {
  start: string;
  end: string;

  constructor(response: unknown) {
    super(response);
    this.start = this.getResponseProperty("Start");
    this.end = this.getResponseProperty("End");
  }
}

export class GovernanceSummaryResponse extends BaseResponse {
  generatedAt: string;
  window: GovernanceWindowResponse;
  collections: {
    total: number;
    governed: number;
    ungoverned: number;
    coveredOnlyByDisabledRule: number;
  };
  items: {
    total: number;
    governed: number;
    ungoverned: number;
    sensitive: number;
    sensitiveAndUngoverned: number;
    credentialAccessIncluded: boolean;
  };
  rules: { total: number; enabled: number; disabled: number; enabledWithoutCollections: number };
  gatingGaps: { count: number };
  leases: { active: number; endingSoon: number };
  approvals: { pending: number; overdue: number; oldestPendingAt: string | null };
  /** `null` when the organization is not entitled to rotation. */
  rotation: {
    configs: number;
    active: number;
    rotating: number;
    paused: number;
    awaitingManualRotation: number;
    overdue: number;
    neverRotated: number;
  } | null;
  /** `null` while the audit trail cannot be read. */
  ruleChanges: {
    created: number;
    updated: number;
    deleted: number;
    truncated: boolean;
  } | null;

  constructor(response: unknown) {
    super(response);
    this.generatedAt = this.getResponseProperty("GeneratedAt");
    this.window = new GovernanceWindowResponse(this.getResponseProperty("Window"));

    const read = (name: string) => new Section(this.getResponseProperty(name));
    const collections = read("Collections");
    this.collections = {
      total: collections.n("Total"),
      governed: collections.n("Governed"),
      ungoverned: collections.n("Ungoverned"),
      coveredOnlyByDisabledRule: collections.n("CoveredOnlyByDisabledRule"),
    };
    const items = read("Items");
    this.items = {
      total: items.n("Total"),
      governed: items.n("Governed"),
      ungoverned: items.n("Ungoverned"),
      sensitive: items.n("Sensitive"),
      sensitiveAndUngoverned: items.n("SensitiveAndUngoverned"),
      // Anything but an explicit `true` is treated as incomplete.
      credentialAccessIncluded: items.value("CredentialAccessIncluded") === true,
    };
    const rules = read("Rules");
    this.rules = {
      total: rules.n("Total"),
      enabled: rules.n("Enabled"),
      disabled: rules.n("Disabled"),
      enabledWithoutCollections: rules.n("EnabledWithoutCollections"),
    };
    this.gatingGaps = { count: read("GatingGaps").n("Count") };
    const leases = read("Leases");
    this.leases = { active: leases.n("Active"), endingSoon: leases.n("EndingSoon") };
    const approvals = read("Approvals");
    this.approvals = {
      pending: approvals.n("Pending"),
      overdue: approvals.n("Overdue"),
      oldestPendingAt: (approvals.value("OldestPendingAt") as string | null | undefined) ?? null,
    };
    const hasRotation = this.getResponseProperty("Rotation") != null;
    const rotation = read("Rotation");
    this.rotation = !hasRotation
      ? null
      : {
          configs: rotation.n("Configs"),
          active: rotation.n("Active"),
          rotating: rotation.n("Rotating"),
          paused: rotation.n("Paused"),
          awaitingManualRotation: rotation.n("AwaitingManualRotation"),
          overdue: rotation.n("Overdue"),
          neverRotated: rotation.n("NeverRotated"),
        };
    const hasRuleChanges = this.getResponseProperty("RuleChanges") != null;
    const ruleChanges = read("RuleChanges");
    this.ruleChanges = !hasRuleChanges
      ? null
      : {
          created: ruleChanges.n("Created"),
          updated: ruleChanges.n("Updated"),
          deleted: ruleChanges.n("Deleted"),
          // A missing flag cannot be taken as "complete".
          truncated: ruleChanges.value("Truncated") !== false,
        };
  }
}

export class GovernanceGatingGapResponse extends BaseResponse {
  cipherId: string;
  gatedCollectionIds: string[];
  ungatedCollectionIds: string[];
  gatingRuleIds: string[];

  constructor(response: unknown) {
    super(response);
    this.cipherId = this.getResponseProperty("CipherId");
    this.gatedCollectionIds = this.getResponseProperty("GatedCollectionIds") ?? [];
    this.ungatedCollectionIds = this.getResponseProperty("UngatedCollectionIds") ?? [];
    this.gatingRuleIds = this.getResponseProperty("GatingRuleIds") ?? [];
  }
}

/**
 * A governance list page: `totalCount` is the size of the whole filtered list, a null
 * `continuationToken` marks the last page.
 */
export class GovernancePageResponse<T> extends BaseResponse {
  data: T[];
  continuationToken: string | null;
  totalCount: number;

  constructor(response: unknown, t: new (dataResponse: unknown) => T) {
    super(response);
    const data = this.getResponseProperty("Data");
    this.data = Array.isArray(data) ? data.map((d) => new t(d)) : [];
    this.continuationToken = this.getResponseProperty("ContinuationToken") ?? null;
    this.totalCount = num(this.getResponseProperty("TotalCount"));
  }
}
