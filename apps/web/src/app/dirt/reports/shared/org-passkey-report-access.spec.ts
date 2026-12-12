import { ProductTierType } from "@bitwarden/common/billing/enums";

import { canAccessOrgPasskeyReport } from "./org-passkey-report-access";

describe("canAccessOrgPasskeyReport", () => {
  const allTiers = [
    ProductTierType.Free,
    ProductTierType.Families,
    ProductTierType.TeamsStarter,
    ProductTierType.Teams,
    ProductTierType.Enterprise,
    undefined,
  ];

  it.each(allTiers)("is denied for tier %p when the base flag is off", (tier) => {
    expect(canAccessOrgPasskeyReport(tier, false, false)).toBe(false);
    expect(canAccessOrgPasskeyReport(tier, false, true)).toBe(false);
  });

  it("allows Families when only the base flag is on", () => {
    expect(canAccessOrgPasskeyReport(ProductTierType.Families, true, false)).toBe(true);
  });

  it.each([
    ProductTierType.Free,
    ProductTierType.TeamsStarter,
    ProductTierType.Teams,
    ProductTierType.Enterprise,
    undefined,
  ])("denies tier %p when only the base flag is on", (tier) => {
    expect(canAccessOrgPasskeyReport(tier, true, false)).toBe(false);
  });

  it.each(allTiers)("allows tier %p when both flags are on", (tier) => {
    expect(canAccessOrgPasskeyReport(tier, true, true)).toBe(true);
  });
});
