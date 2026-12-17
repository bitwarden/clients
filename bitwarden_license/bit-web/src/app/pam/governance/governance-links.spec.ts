import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";

import { governanceLinks } from "./governance-links";

const org = (overrides: Partial<Organization> = {}) =>
  ({
    id: "org-1",
    canManageAccessRules: true,
    canViewAllCollections: true,
    ...overrides,
  }) as Organization;

describe("governanceLinks", () => {
  it("links to every page the caller can open", () => {
    const links = governanceLinks(org());

    expect(links.accessRules).toEqual(["/organizations", "org-1", "pam", "access-rules"]);
    expect(links.createAccessRule).toEqual([
      "/organizations",
      "org-1",
      "pam",
      "access-rules",
      "new",
    ]);
    expect(links.accessRule("r1")).toEqual([
      "/organizations",
      "org-1",
      "pam",
      "access-rules",
      "r1",
    ]);
    expect(links.vault).toEqual(["/organizations", "org-1", "vault"]);
  });

  it("hides the vault link, and so every item and shared folder link, without canViewAllCollections", () => {
    expect(governanceLinks(org({ canViewAllCollections: false })).vault).toBeNull();
  });

  it("hides access-rule links without canManageAccessRules", () => {
    const links = governanceLinks(org({ canManageAccessRules: false }));
    expect(links.accessRules).toBeNull();
    expect(links.createAccessRule).toBeNull();
    expect(links.accessRule("r1")).toBeNull();
  });
});
