import { TestBed } from "@angular/core/testing";
import { Route, ROUTES } from "@angular/router";

import { hasPremiumGuard } from "../../billing/guards/has-premium.guard";

import { ReportsRoutingModule } from "./reports-routing.module";

jest.mock("../../billing/guards/has-premium.guard", () => ({
  hasPremiumGuard: jest.fn((nudgeOptions: unknown) => ({ nudgeOptions })),
}));

describe("ReportsRoutingModule", () => {
  const reportsNudgeOptions = {
    titleKey: "reportsUpgradeTitle",
    descriptionKey: "reportsUpgradeDescription",
    unlockedFeatureKeys: [
      "reportsUnlockWeakReusedExposed",
      "reportsUnlockUnsecureWebsites",
      "reportsUnlockInactive2fa",
    ],
  };

  let reportRoutes: Route[];

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [ReportsRoutingModule] });
    reportRoutes = TestBed.inject(ROUTES).flat()[0].children ?? [];
  });

  const routeAt = (path: string) => reportRoutes.find((route) => route.path === path);

  it.each([
    "reused-passwords-report",
    "unsecured-websites-report",
    "weak-passwords-report",
    "exposed-passwords-report",
    "inactive-two-factor-report",
    "passkey-report",
  ])("runs the premium guard with the reports nudge options first on %s", (path) => {
    expect(routeAt(path)?.canActivate?.[0]).toEqual({ nudgeOptions: reportsNudgeOptions });
  });

  it("leaves the data breach report free", () => {
    expect(routeAt("breach-report")?.canActivate).toBeUndefined();
  });

  it("creates no premium guard beyond the six premium reports", () => {
    expect(hasPremiumGuard).toHaveBeenCalledTimes(6);
  });
});
