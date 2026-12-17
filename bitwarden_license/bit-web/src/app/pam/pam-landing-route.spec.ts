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
    expect(pamLandingRoute(member({ manageAccessRules: true }))).toBe("access-rules");
  });

  it("lands an auditor on the audit log", () => {
    expect(pamLandingRoute(member({ accessEventLogs: true }))).toBe("audit");
  });

  it("lands an auditor nowhere when the organization does not use PAM", () => {
    const auditor = member({ accessEventLogs: true });
    auditor.usePam = false;
    expect(pamLandingRoute(auditor)).toBeUndefined();
  });

  it("lands a rotation admin on the rotation pages", () => {
    expect(pamLandingRoute(member({ manageRotation: true }))).toBe("rotation");
  });

  it("lands a member who can only read the coverage page on it", () => {
    expect(pamLandingRoute(member({ accessReports: true }))).toBe("access-coverage");
  });

  it("lands a provider user who could read reports nowhere on the coverage page", () => {
    const provider = buildTestOrganization({
      id: "org-id",
      enabled: true,
      usePam: true,
      type: OrganizationUserType.Owner,
      isProviderUser: true,
    });
    expect(pamLandingRoute(provider)).toBeUndefined();
  });

  it("prefers every other section over the coverage page", () => {
    expect(pamLandingRoute(member({ accessReports: true, manageRotation: true }))).toBe("rotation");
  });

  it("prefers the rules list when a member holds more than one", () => {
    expect(pamLandingRoute(member({ manageAccessRules: true, manageRotation: true }))).toBe(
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
    expect(pamLandingRoute(provider)).toBeUndefined();
  });

  it("lands a member holding none of the four nowhere", () => {
    expect(pamLandingRoute(member({}))).toBeUndefined();
  });
});
