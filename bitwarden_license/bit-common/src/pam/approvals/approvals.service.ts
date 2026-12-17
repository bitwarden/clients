import type { UserId } from "@bitwarden/common/types/guid";
import type { AccessRequestView } from "@bitwarden/sdk-internal";

import { describePamError, isLeaseLive, PamSdkService, sdkIdToString, toSdkId } from "../shared";

const HISTORY_PAGE_SIZE = 100;
const HISTORY_MAX_PAGES = 20;

/** Whether a lease an approver may still end is running. */
export type ApprovalLeaseLiveness = "live" | "ended";

export type ApprovalVerdict = "approve" | "deny";

/**
 * An access request as the approver sees it: ids, states and timestamps, plus the requester and
 * reason the web vault shows the same approver. The requester and reason are untrusted free text.
 */
export interface ApprovalRow {
  id: string;
  cipherId: string;
  collectionId: string;
  organizationId?: string;
  requesterId: string;
  /** The requester's name, falling back to their email, as the web vault's approvals tab does. */
  requesterName?: string;
  requesterEmail?: string;
  /** The requester's reason, trimmed; absent when blank, as `reasonText` in the web vault. */
  reason?: string;
  ruleId?: string;
  status: string;
  leaseNotBefore: string;
  leaseNotAfter: string;
  submittedAt: string;
  resolvedAt?: string;
  extensionOfLeaseId?: string;
  awaitingActivation: boolean;
  /** The human decider's verdict, once the request is decided. */
  verdict?: string;
  producedLeaseId?: string;
  producedLeaseStatus?: string;
  producedLeaseNotAfter?: string;
}

/** The partial view `decide` returns: only what the server guarantees. */
export interface ApprovalDecisionResult {
  id: string;
  status: string;
  resolvedAt?: string;
  verdict: string;
}

export interface ManagedLeaseRow {
  leaseId: string;
  requestId: string;
  cipherId: string;
  collectionId: string;
  organizationId?: string;
  requesterId: string;
  leaseStatus: string;
  notAfter?: string;
  liveness: ApprovalLeaseLiveness;
}

/** The refusals of `decide` and `cancel` that mean someone else got there first. */
export type ApprovalSettledOutcome = "already-resolved" | "window-ended";

const SETTLED_CODES: ReadonlySet<string> = new Set<ApprovalSettledOutcome>([
  "already-resolved",
  "window-ended",
]);

/**
 * The non-fatal outcome behind a failure: the request was already resolved (decided by another
 * approver, withdrawn or retracted) or its window has ended. `undefined` for any other failure.
 */
export function settledOutcome(e: unknown): ApprovalSettledOutcome | undefined {
  const code = describePamError(e).code;
  return code != null && SETTLED_CODES.has(code) ? (code as ApprovalSettledOutcome) : undefined;
}

export function toApprovalRow(view: AccessRequestView): ApprovalRow {
  return {
    id: sdkIdToString(view.id),
    cipherId: sdkIdToString(view.cipherId),
    collectionId: sdkIdToString(view.collectionId),
    organizationId: view.organizationId == null ? undefined : sdkIdToString(view.organizationId),
    requesterId: sdkIdToString(view.requesterId),
    requesterName: view.requesterName || view.requesterEmail || undefined,
    requesterEmail: view.requesterEmail || undefined,
    reason: view.reason?.trim() || undefined,
    ruleId: view.ruleId == null ? undefined : sdkIdToString(view.ruleId),
    status: view.status,
    leaseNotBefore: view.leaseNotBefore,
    leaseNotAfter: view.leaseNotAfter,
    submittedAt: view.submittedAt,
    resolvedAt: view.resolvedAt,
    extensionOfLeaseId:
      view.extensionOfLeaseId == null ? undefined : sdkIdToString(view.extensionOfLeaseId),
    awaitingActivation: view.awaitingActivation,
    verdict: view.humanDecision?.verdict,
    producedLeaseId: view.producedLeaseId == null ? undefined : sdkIdToString(view.producedLeaseId),
    producedLeaseStatus: view.producedLeaseStatus,
    producedLeaseNotAfter: view.producedLeaseNotAfter,
  };
}

/** Pending rows whose window already closed can no longer be approved, so they are dropped. */
export function dropExpiredInbox(rows: AccessRequestView[], nowMs: number): AccessRequestView[] {
  return rows.filter((row) => isLeaseLive({ notAfter: row.leaseNotAfter }, nowMs));
}

/**
 * The leases the approved requests produced, since the SDK has no org-wide lease list. A lease is live while its status is `active` and its window is open.
 */
export function deriveManagedLeases(rows: AccessRequestView[], nowMs: number): ManagedLeaseRow[] {
  const leases: ManagedLeaseRow[] = [];
  for (const row of rows) {
    if (row.producedLeaseId == null) {
      continue;
    }
    const notAfter = row.producedLeaseNotAfter ?? row.leaseNotAfter;
    const live = row.producedLeaseStatus === "active" && isLeaseLive({ notAfter }, nowMs);
    leases.push({
      leaseId: sdkIdToString(row.producedLeaseId),
      requestId: sdkIdToString(row.id),
      cipherId: sdkIdToString(row.cipherId),
      collectionId: sdkIdToString(row.collectionId),
      organizationId: row.organizationId == null ? undefined : sdkIdToString(row.organizationId),
      requesterId: sdkIdToString(row.requesterId),
      leaseStatus: row.producedLeaseStatus ?? "unknown",
      notAfter,
      liveness: live ? "live" : "ended",
    });
  }
  return leases;
}

/**
 * The approver's operations. Audience is anyone with Manage on a governed collection, or an
 * admin who can edit all items. This service does not gate on a role itself: the CLI refuses
 * approval commands before they reach it, from the locally synced organizations and collections
 * (`ApproverPrivilegeService`, applied by the CLI's approver guard). That check is local and
 * fails closed, so a user who has just been granted Manage must `bw sync` before the commands
 * work; the server is not asked. Requesters, comments and reasons are passed through and never logged.
 */
export class ApprovalsService {
  constructor(
    private pamSdk: PamSdkService,
    private now: () => number = () => Date.now(),
  ) {}

  async inbox(userId: UserId): Promise<ApprovalRow[]> {
    const rows = await this.pamSdk.run(userId, (pam) => pam.approvals().list_inbox());
    return dropExpiredInbox(rows, this.now()).map(toApprovalRow);
  }

  /**
   * Every ended request the caller can see. The SDK reads the history a page at a time, so this
   * walks the pages, newest first, up to {@link HISTORY_MAX_PAGES} pages.
   */
  async history(userId: UserId): Promise<ApprovalRow[]> {
    const rows: AccessRequestView[] = [];
    for (let page = 0; page < HISTORY_MAX_PAGES; page++) {
      const result = await this.pamSdk.run(userId, (pam) =>
        pam.approvals().list_history({
          page,
          pageSize: HISTORY_PAGE_SIZE,
          statuses: [],
          collectionIds: [],
          requesterIds: [],
        }),
      );
      rows.push(...result.requests);
      if (result.requests.length === 0 || rows.length >= result.total) {
        break;
      }
    }
    return rows.map(toApprovalRow);
  }

  /**
   * The live leases produced by requests the caller can manage, from the approved list, which
   * holds only requests that can still give access. A lease whose window has closed since the
   * read is dropped.
   */
  async managedLeases(userId: UserId): Promise<ManagedLeaseRow[]> {
    const rows = await this.pamSdk.run(userId, (pam) => pam.approvals().list_approved());
    return deriveManagedLeases(rows, this.now()).filter((l) => l.liveness === "live");
  }

  /** `decide` returns a partial view, so only the id, status, resolved time and verdict are read. */
  async decide(
    userId: UserId,
    requestId: string,
    verdict: ApprovalVerdict,
    comment: string | undefined,
  ): Promise<ApprovalDecisionResult> {
    const id = toSdkId<AccessRequestView["id"]>(requestId, "request id");
    const view = await this.pamSdk.run(userId, (pam) =>
      pam.approvals().decide(id, { verdict, comment }),
    );
    const decided = view.decisions?.[view.decisions.length - 1];
    return {
      id: sdkIdToString(view.id),
      status: view.status,
      resolvedAt: view.resolvedAt,
      verdict: view.humanDecision?.verdict ?? decided?.verdict ?? verdict,
    };
  }

  /**
   * Revokes an approved request the requester has not started. The server records it as the
   * approver's denial, and the reason is shown to the requester.
   */
  async withdraw(userId: UserId, requestId: string, reason: string): Promise<void> {
    const id = toSdkId<AccessRequestView["id"]>(requestId, "request id");
    await this.pamSdk.run(userId, (pam) => pam.approvals().revoke(id, { reason }));
  }

  /** Ends a live lease through `leases().end`. The reason goes to the audit trail only. */
  async revokeLease(userId: UserId, leaseId: string, reason: string | undefined): Promise<void> {
    const id = toSdkId<NonNullable<AccessRequestView["producedLeaseId"]>>(leaseId, "lease id");
    await this.pamSdk.run(userId, (pam) => pam.leases().end(id, { reason }));
  }
}
