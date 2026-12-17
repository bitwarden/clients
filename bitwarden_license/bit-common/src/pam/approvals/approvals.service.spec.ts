import { mock } from "jest-mock-extended";

import type {
  AccessRequestView,
  AccessRequestHistoryPage,
  ApprovalsClient,
} from "@bitwarden/sdk-internal";

import { createPamSdkTestKit, PAM_TEST_USER_ID } from "../shared/testing/pam-test-helpers";

import { ApprovalsService, deriveManagedLeases } from "./approvals.service";

const NOW = Date.parse("2026-06-01T12:00:00Z");
const ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const LEASE = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function view(overrides: Partial<AccessRequestView> = {}): AccessRequestView {
  return {
    id: ID,
    cipherId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    collectionId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
    organizationId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
    requesterId: "ffffffff-ffff-4fff-8fff-ffffffffffff",
    status: "pending",
    leaseNotBefore: "2026-06-01T11:00:00Z",
    leaseNotAfter: "2026-06-01T13:00:00Z",
    reason: "secret reason",
    submittedAt: "2026-06-01T10:00:00Z",
    decisions: [],
    awaitingActivation: false,
    requesterName: "Someone",
    requesterEmail: "someone@example.com",
    ...overrides,
  } as unknown as AccessRequestView;
}

function historyPage(
  requests: AccessRequestView[],
  total = requests.length,
): AccessRequestHistoryPage {
  return { requests, total, requesters: [], collectionIds: [] };
}

describe("ApprovalsService", () => {
  let kit: ReturnType<typeof createPamSdkTestKit>;
  const approvals = mock<ApprovalsClient>();
  let service: ApprovalsService;

  beforeEach(() => {
    jest.resetAllMocks();
    kit = createPamSdkTestKit();
    kit.pam.approvals.mockReturnValue(approvals);
    service = new ApprovalsService(kit.pamSdkService, () => NOW);
  });

  it("drops inbox rows whose window has passed", async () => {
    approvals.list_inbox.mockResolvedValue([
      view(),
      view({ id: LEASE as never, leaseNotAfter: "2026-06-01T11:59:00Z" }),
    ]);
    const rows = await service.inbox(PAM_TEST_USER_ID);
    expect(rows.map((r) => r.id)).toEqual([ID]);
  });

  it("carries the requester and trimmed reason from the SDK view", async () => {
    approvals.list_inbox.mockResolvedValue([view({ reason: "  need it  " })]);
    const [row] = await service.inbox(PAM_TEST_USER_ID);
    expect(row.requesterName).toBe("Someone");
    expect(row.requesterEmail).toBe("someone@example.com");
    expect(row.reason).toBe("need it");
  });

  it("falls back from the requester's name to their email, then to nothing", async () => {
    approvals.list_history.mockResolvedValue(
      historyPage([
        view({ requesterName: undefined }),
        view({ requesterName: "", requesterEmail: undefined, reason: "   " }),
        view({ requesterName: undefined, requesterEmail: undefined, reason: undefined }),
      ]),
    );
    const rows = await service.history(PAM_TEST_USER_ID);
    expect(rows[0].requesterName).toBe("someone@example.com");
    expect(rows[0].requesterEmail).toBe("someone@example.com");
    expect(rows[1].requesterName).toBeUndefined();
    expect(rows[1].requesterEmail).toBeUndefined();
    expect(rows[1].reason).toBeUndefined();
    expect(rows[2].requesterName).toBeUndefined();
    expect(rows[2].reason).toBeUndefined();
  });

  it("returns an empty inbox for a non-approver", async () => {
    approvals.list_inbox.mockResolvedValue([]);
    expect(await service.inbox(PAM_TEST_USER_ID)).toEqual([]);
  });

  it("walks the history a page at a time until every row is read", async () => {
    approvals.list_history
      .mockResolvedValueOnce(historyPage([view({ id: ID as never })], 2))
      .mockResolvedValueOnce(historyPage([view({ id: LEASE as never })], 2));
    const rows = await service.history(PAM_TEST_USER_ID);
    expect(rows.map((r) => r.id)).toEqual([ID, LEASE]);
    expect(approvals.list_history).toHaveBeenCalledTimes(2);
    expect(approvals.list_history).toHaveBeenNthCalledWith(2, {
      page: 1,
      pageSize: 100,
      statuses: [],
      collectionIds: [],
      requesterIds: [],
    });
  });

  it("stops on an empty page even when the total says more", async () => {
    approvals.list_history.mockResolvedValue(historyPage([], 5));
    expect(await service.history(PAM_TEST_USER_ID)).toEqual([]);
    expect(approvals.list_history).toHaveBeenCalledTimes(1);
  });

  it("lists only live managed leases from the approved requests", async () => {
    approvals.list_approved.mockResolvedValue([
      view({
        status: "approved",
        producedLeaseId: LEASE as never,
        producedLeaseStatus: "active",
        producedLeaseNotAfter: "2026-06-01T13:00:00Z",
      }),
      view({
        id: "11111111-1111-4111-8111-111111111112" as never,
        producedLeaseId: "11111111-1111-4111-8111-111111111113" as never,
        producedLeaseStatus: "revoked",
      }),
      view({ id: "11111111-1111-4111-8111-111111111114" as never, status: "denied" }),
    ]);
    expect((await service.managedLeases(PAM_TEST_USER_ID)).map((l) => l.leaseId)).toEqual([LEASE]);
  });

  it("marks an active lease past its window as ended", () => {
    const [lease] = deriveManagedLeases(
      [
        view({
          producedLeaseId: LEASE as never,
          producedLeaseStatus: "active",
          producedLeaseNotAfter: "2026-06-01T11:00:00Z",
        }),
      ],
      NOW,
    );
    expect(lease.liveness).toBe("ended");
  });
});
