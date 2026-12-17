import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";

import { governanceAccess } from "./governance-access";

const org = (overrides: Partial<Organization> = {}) =>
  ({ usePam: true, canAccessReports: true, isProviderUser: false, ...overrides }) as Organization;

describe("governanceAccess", () => {
  it("allows a PAM org member who can access reports", () => {
    expect(governanceAccess(org())).toBe(true);
  });

  it("denies when the organization does not use PAM", () => {
    expect(governanceAccess(org({ usePam: false }))).toBe(false);
  });

  it("denies without the reports permission", () => {
    expect(governanceAccess(org({ canAccessReports: false }))).toBe(false);
  });

  it("denies provider users, whom isAdmin counts as owners", () => {
    expect(governanceAccess(org({ isProviderUser: true }))).toBe(false);
  });
});
