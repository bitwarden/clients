import { PolicyType } from "../../admin-console/enums";
import { PolicyData } from "../../admin-console/models/data/policy.data";
import { Policy } from "../../admin-console/models/domain/policy";
import { OrganizationId, PolicyId } from "../../types/guid";
import { WhoCanAccessType } from "../models/send-who-can-access-type";

import {
  effectiveAllowedDomains,
  effectiveDeletionPolicy,
  effectiveWhoCanAccess,
} from "./send-controls-policy";

function makePolicy(orgId: string, data: Record<string, unknown> | null | undefined): Policy {
  return new Policy({
    id: `policy-${orgId}` as PolicyId,
    organizationId: orgId,
    type: PolicyType.SendControls,
    data: data as PolicyData["data"],
    enabled: true,
    revisionDate: new Date().toISOString(),
  });
}

describe("send-controls-policy", () => {
  describe("effectiveWhoCanAccess", () => {
    it.each([[null], [undefined], [[]]])("returns null when policies are %p", (policies) => {
      expect(effectiveWhoCanAccess(policies)).toBeNull();
    });

    it("returns null when no policy specifies who can access", () => {
      const policies = [
        makePolicy("org-1", null),
        makePolicy("org-2", undefined),
        makePolicy("org-3", {}),
      ];

      expect(effectiveWhoCanAccess(policies)).toBeNull();
    });

    it.each([
      WhoCanAccessType.Any,
      WhoCanAccessType.PasswordProtected,
      WhoCanAccessType.SpecificPeople,
    ])("returns %s from a single policy", (whoCanAccess) => {
      expect(effectiveWhoCanAccess([makePolicy("org-1", { whoCanAccess })])).toBe(whoCanAccess);
    });

    it.each([
      [
        WhoCanAccessType.Any,
        WhoCanAccessType.PasswordProtected,
        WhoCanAccessType.PasswordProtected,
      ],
      [WhoCanAccessType.Any, WhoCanAccessType.SpecificPeople, WhoCanAccessType.SpecificPeople],
      [
        WhoCanAccessType.PasswordProtected,
        WhoCanAccessType.SpecificPeople,
        WhoCanAccessType.SpecificPeople,
      ],
    ])("returns the most restrictive of %s and %s in either order", (first, second, expected) => {
      const a = makePolicy("org-1", { whoCanAccess: first });
      const b = makePolicy("org-2", { whoCanAccess: second });

      expect(effectiveWhoCanAccess([a, b])).toBe(expected);
      expect(effectiveWhoCanAccess([b, a])).toBe(expected);
    });

    it("ignores policies without data or with unknown values", () => {
      const policies = [
        makePolicy("org-1", null),
        makePolicy("org-2", { whoCanAccess: 99 }),
        makePolicy("org-3", { whoCanAccess: WhoCanAccessType.PasswordProtected }),
      ];

      expect(effectiveWhoCanAccess(policies)).toBe(WhoCanAccessType.PasswordProtected);
    });
  });

  describe("effectiveAllowedDomains", () => {
    it.each([[null], [undefined], [[]]])("returns null when policies are %p", (policies) => {
      expect(effectiveAllowedDomains(policies)).toBeNull();
    });

    it("returns null when no policy specifies domains", () => {
      const policies = [
        makePolicy("org-1", null),
        makePolicy("org-2", { allowedDomains: null }),
        makePolicy("org-3", { allowedDomains: "" }),
        makePolicy("org-4", { allowedDomains: " , ," }),
      ];

      expect(effectiveAllowedDomains(policies)).toBeNull();
    });

    it("normalizes the domains of a single policy", () => {
      const policies = [makePolicy("org-1", { allowedDomains: " Example.com, ,bitwarden.com " })];

      expect(effectiveAllowedDomains(policies)).toEqual(["bitwarden.com", "example.com"]);
    });

    it("unions domains across policies regardless of each policy's auth type", () => {
      const a = makePolicy("org-1", {
        whoCanAccess: WhoCanAccessType.SpecificPeople,
        allowedDomains: "a.com,Shared.com",
      });
      const b = makePolicy("org-2", {
        whoCanAccess: WhoCanAccessType.PasswordProtected,
        allowedDomains: "shared.COM, b.com",
      });
      const expected = ["a.com", "b.com", "shared.com"];

      expect(effectiveAllowedDomains([a, b])).toEqual(expected);
      expect(effectiveAllowedDomains([b, a])).toEqual(expected);
    });

    it("ignores policies without data", () => {
      const policies = [
        makePolicy("org-1", null),
        makePolicy("org-2", { allowedDomains: "a.com" }),
      ];

      expect(effectiveAllowedDomains(policies)).toEqual(["a.com"]);
    });
  });

  describe("effectiveDeletionPolicy", () => {
    it.each([[null], [undefined], [[]]])("returns null when policies are %p", (policies) => {
      expect(effectiveDeletionPolicy(policies)).toBeNull();
    });

    it("returns null when no policy specifies deletion hours", () => {
      const policies = [makePolicy("org-1", null), makePolicy("org-2", { deletionHours: null })];

      expect(effectiveDeletionPolicy(policies)).toBeNull();
    });

    it("returns the deletion hours and organization of a single policy", () => {
      expect(effectiveDeletionPolicy([makePolicy("org-1", { deletionHours: 72 })])).toEqual({
        deletionHours: 72,
        organizationId: "org-1" as OrganizationId,
      });
    });

    it("returns the shortest deletion hours and its organization in either order", () => {
      const a = makePolicy("org-1", { deletionHours: 168 });
      const b = makePolicy("org-2", { deletionHours: 24 });
      const expected = { deletionHours: 24, organizationId: "org-2" as OrganizationId };

      expect(effectiveDeletionPolicy([a, b])).toEqual(expected);
      expect(effectiveDeletionPolicy([b, a])).toEqual(expected);
    });

    it("uses the first policy's organization when deletion hours tie", () => {
      const a = makePolicy("org-1", { deletionHours: 24 });
      const b = makePolicy("org-2", { deletionHours: 24 });

      expect(effectiveDeletionPolicy([a, b])?.organizationId).toBe("org-1");
      expect(effectiveDeletionPolicy([b, a])?.organizationId).toBe("org-2");
    });

    it("ignores policies without data", () => {
      const policies = [makePolicy("org-1", null), makePolicy("org-2", { deletionHours: 48 })];

      expect(effectiveDeletionPolicy(policies)).toEqual({
        deletionHours: 48,
        organizationId: "org-2" as OrganizationId,
      });
    });
  });
});
