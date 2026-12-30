import { mock, MockProxy } from "jest-mock-extended";
import { firstValueFrom, of } from "rxjs";

import { newGuid } from "@bitwarden/guid";

import { UserId } from "../../../types/guid";
import { OrganizationUserStatusType, PolicyType } from "../../enums";
import { Organization } from "../../models/domain/organization";
import { Policy } from "../../models/domain/policy";
import { PolicyService } from "../policy/policy.service.abstraction";

import {
  canAccessAccessIntelligence,
  canAccessOrgAdmin,
  filterOrganizationsByOwnershipPolicy,
  isConfirmedEnabledMemberOrg,
  singleOrganizationPolicyApplies$,
} from "./organization.service.abstraction";

describe("singleOrganizationPolicyApplies$", () => {
  const userId = newGuid() as UserId;
  let policyService: MockProxy<PolicyService>;

  beforeEach(() => {
    policyService = mock<PolicyService>();
  });

  it("returns true when SingleOrg applies and AutoConfirm does not", async () => {
    policyService.policyAppliesToUser$.mockImplementation((policyType) => {
      if (policyType === PolicyType.SingleOrg) {
        return of(true);
      }
      return of(false);
    });

    const result = await firstValueFrom(singleOrganizationPolicyApplies$(userId, policyService));

    expect(result).toBe(true);
  });

  it("returns true when AutoConfirm applies and SingleOrg does not", async () => {
    policyService.policyAppliesToUser$.mockImplementation((policyType) => {
      if (policyType === PolicyType.AutomaticUserConfirmation) {
        return of(true);
      }
      return of(false);
    });

    const result = await firstValueFrom(singleOrganizationPolicyApplies$(userId, policyService));

    expect(result).toBe(true);
  });

  it("returns true when both SingleOrg and AutoConfirm apply", async () => {
    policyService.policyAppliesToUser$.mockReturnValue(of(true));

    const result = await firstValueFrom(singleOrganizationPolicyApplies$(userId, policyService));

    expect(result).toBe(true);
  });

  it("returns false when neither SingleOrg nor AutoConfirm applies", async () => {
    policyService.policyAppliesToUser$.mockReturnValue(of(false));

    const result = await firstValueFrom(singleOrganizationPolicyApplies$(userId, policyService));

    expect(result).toBe(false);
  });
});

describe("canAccessAccessIntelligence", () => {
  it("returns true when the org has the ability and the user has report access", () => {
    const org = { canUseAccessIntelligence: true, canAccessReports: true } as Organization;

    expect(canAccessAccessIntelligence(org)).toBe(true);
  });

  it("returns false when the org has the ability but the user lacks report access", () => {
    const org = { canUseAccessIntelligence: true, canAccessReports: false } as Organization;

    expect(canAccessAccessIntelligence(org)).toBe(false);
  });

  it("returns false when the user has report access but the org lacks the ability", () => {
    const org = { canUseAccessIntelligence: false, canAccessReports: true } as Organization;

    expect(canAccessAccessIntelligence(org)).toBe(false);
  });

  it("returns false when neither the ability nor report access is present", () => {
    const org = { canUseAccessIntelligence: false, canAccessReports: false } as Organization;

    expect(canAccessAccessIntelligence(org)).toBe(false);
  });
});

describe("canAccessOrgAdmin", () => {
  const none = {
    enabled: true,
    canManageUsers: false,
    canManageUsersPassword: false,
    canManageGroups: false,
    canAccessReports: false,
    canAccessEventLogs: false,
    isOwner: false,
    canManagePolicies: false,
    canManageSso: false,
    canManageScim: false,
    canAccessImport: false,
    canAccessExport: false,
    canManageDeviceApprovals: false,
    canViewAllCollections: false,
    canManageAccessRules: false,
    canManageRotation: false,
  } as Organization;

  it("returns false when the member holds nothing the Admin Console exposes", () => {
    expect(canAccessOrgAdmin(none)).toBe(false);
  });

  it("returns true when the member can only author access rules", () => {
    const org = { ...none, canManageAccessRules: true } as Organization;

    expect(canAccessOrgAdmin(org)).toBe(true);
  });

  it("returns true when the member can only administer the rotation fleet", () => {
    const org = { ...none, canManageRotation: true } as Organization;

    expect(canAccessOrgAdmin(org)).toBe(true);
  });

  it("returns false for a disabled organization, even holding the access-rule permission", () => {
    const org = { ...none, enabled: false, canManageAccessRules: true } as Organization;

    expect(canAccessOrgAdmin(org)).toBe(false);
  });
});

describe("isConfirmedEnabledMemberOrg", () => {
  it.each([
    {
      name: "returns true for a confirmed enabled member organization",
      org: {
        isMember: true,
        enabled: true,
        status: OrganizationUserStatusType.Confirmed,
      } as Organization,
      expected: true,
    },
    {
      name: "returns false for a disabled organization",
      org: {
        isMember: true,
        enabled: false,
        status: OrganizationUserStatusType.Confirmed,
      } as Organization,
      expected: false,
    },
    {
      name: "returns false for an unconfirmed organization",
      org: {
        isMember: true,
        enabled: true,
        status: OrganizationUserStatusType.Invited,
      } as Organization,
      expected: false,
    },
    {
      name: "returns false for a non-member organization",
      org: {
        isMember: false,
        enabled: true,
        status: OrganizationUserStatusType.Confirmed,
      } as Organization,
      expected: false,
    },
  ])("$name", ({ org, expected }) => {
    expect(isConfirmedEnabledMemberOrg(org)).toBe(expected);
  });
});

describe("filterOrganizationsByOwnershipPolicy", () => {
  const alpha = { id: "org-alpha", name: "Alpha" } as Organization;
  const zebra = { id: "org-zebra", name: "Zebra" } as Organization;

  it("returns only policy-enforcing organizations when at least one matches", () => {
    const policies = [{ organizationId: "org-zebra" } as Policy];

    expect(filterOrganizationsByOwnershipPolicy([alpha, zebra], policies)).toEqual([zebra]);
  });

  it("returns all organizations when no ownership policies apply", () => {
    expect(filterOrganizationsByOwnershipPolicy([alpha, zebra], [])).toEqual([alpha, zebra]);
  });

  it("returns all organizations when policies only reference organizations outside the list", () => {
    const policies = [{ organizationId: "org-other" } as Policy];

    expect(filterOrganizationsByOwnershipPolicy([alpha, zebra], policies)).toEqual([alpha, zebra]);
  });
});
