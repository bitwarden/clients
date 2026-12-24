import { OrganizationUserType } from "@bitwarden/common/admin-console/enums";
import { PermissionsApi } from "@bitwarden/common/admin-console/models/api/permissions.api";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { buildTestOrganization } from "@bitwarden/common/spec";

import { pamLandingRoute } from "./pam-landing-route";

function member(permissions: Partial<PermissionsApi>): Organization {
  return buildTestOrganization({
    id: "org-id",
    enabled: true,
    isMember: true,
    usePam: true,
    useEvents: true,
    type: OrganizationUserType.Custom,
    permissions: Object.assign(new PermissionsApi(), permissions),
  });
}

describe("pamLandingRoute", () => {
  it("lands a rule author on the rules list", () => {
    expect(pamLandingRoute(member({ manageAccessRules: true }), false)).toBe("access-rules");
  });

  it("lands an auditor on the audit log", () => {
    expect(pamLandingRoute(member({ accessEventLogs: true }), false)).toBe("audit");
  });

  it("lands an auditor nowhere when the organization does not use PAM", () => {
    const auditor = member({ accessEventLogs: true });
    auditor.usePam = false;
    expect(pamLandingRoute(auditor, false)).toBeUndefined();
  });

  it("lands a rotation admin on the rotation pages", () => {
    expect(pamLandingRoute(member({ manageRotation: true }), false)).toBe("rotation");
  });

  it("prefers the rules list when a member holds more than one", () => {
    expect(pamLandingRoute(member({ manageAccessRules: true, manageRotation: true }), false)).toBe(
      "access-rules",
    );
  });

  it("lands a provider user nowhere, since the audit log refuses providers", () => {
    const provider = buildTestOrganization({
      id: "org-id",
      enabled: true,
      usePam: true,
      useEvents: true,
      type: OrganizationUserType.Owner,
      isProviderUser: true,
    });
    expect(pamLandingRoute(provider, true)).toBeUndefined();
  });

  it("lands a member holding none of the sections nowhere", () => {
    expect(pamLandingRoute(member({}), true)).toBeUndefined();
  });

  describe("with the Coverage flag on", () => {
    it("lands a member holding only AccessReports on Coverage insights", () => {
      expect(pamLandingRoute(member({ accessReports: true }), true)).toBe("access-coverage");
    });

    it("lands an AccessReports member nowhere when the organization does not use PAM", () => {
      const reader = member({ accessReports: true });
      reader.usePam = false;
      expect(pamLandingRoute(reader, true)).toBeUndefined();
    });

    it("keeps Coverage insights behind every other section", () => {
      expect(pamLandingRoute(member({ accessReports: true, accessEventLogs: true }), true)).toBe(
        "audit",
      );
      expect(pamLandingRoute(member({ accessReports: true, manageRotation: true }), true)).toBe(
        "rotation",
      );
      expect(pamLandingRoute(member({ accessReports: true, manageAccessRules: true }), true)).toBe(
        "access-rules",
      );
    });
  });

  describe("with the Coverage flag off", () => {
    it("lands a member holding only AccessReports nowhere, rather than on a closed page", () => {
      expect(pamLandingRoute(member({ accessReports: true }), false)).toBeUndefined();
    });

    it("still lands the other sections as usual", () => {
      expect(pamLandingRoute(member({ accessReports: true, accessEventLogs: true }), false)).toBe(
        "audit",
      );
    });
  });
});
