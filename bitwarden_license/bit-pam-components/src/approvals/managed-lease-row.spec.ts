import type { AccessRequestView } from "@bitwarden/bit-pam";

import { isUnstartedApproval } from "./managed-lease-row";

function request(overrides: Record<string, unknown> = {}): AccessRequestView {
  return {
    id: "req-1",
    status: "approved",
    producedLeaseId: null,
    extensionOfLeaseId: null,
    ...overrides,
  } as unknown as AccessRequestView;
}

describe("isUnstartedApproval", () => {
  it("returns true for an approved request with no lease and no extension", () => {
    expect(isUnstartedApproval(request())).toBe(true);
  });

  it("returns false when the requester has already started the lease", () => {
    expect(isUnstartedApproval(request({ producedLeaseId: "lease-1" }))).toBe(false);
  });

  it("returns false for a non-approved request", () => {
    expect(isUnstartedApproval(request({ status: "pending" }))).toBe(false);
    expect(isUnstartedApproval(request({ status: "denied" }))).toBe(false);
  });

  it("returns false for an applied extension — the lease was already moved, revoke it instead", () => {
    // An extension has no producedLeaseId (it moves the parent lease rather than minting a new one)
    // but it must not be withdrawable after the fact.
    expect(isUnstartedApproval(request({ extensionOfLeaseId: "lease-1" }))).toBe(false);
  });
});
