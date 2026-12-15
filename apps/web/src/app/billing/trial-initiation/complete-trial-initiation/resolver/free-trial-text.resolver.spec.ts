import { ActivatedRouteSnapshot, RouterStateSnapshot } from "@angular/router";

import { ProductTierType, ProductType } from "@bitwarden/common/billing/enums";

import { freeTrialTextResolver } from "./free-trial-text.resolver";

const route = {
  queryParams: {},
} as ActivatedRouteSnapshot;

const routerStateSnapshot = {} as RouterStateSnapshot;

describe("freeTrialTextResolver", () => {
  beforeEach(() => {
    route.queryParams = {};
  });

  it("shows the plan trial header", () => {
    route.queryParams = {
      product: `${ProductType.PasswordManager}`,
      productTier: `${ProductTierType.Teams}`,
      trialLength: "14",
    };

    expect(freeTrialTextResolver(route, routerStateSnapshot)).toEqual({
      key: "setUpFreePlanTrial",
      placeholders: [14, "Teams"],
    });
  });

  it("shows the Enterprise trial header for a Privileged Controls link", () => {
    route.queryParams = {
      product: `${ProductType.PasswordManager},${ProductType.PrivilegedControls}`,
      productTier: `${ProductTierType.Enterprise}`,
    };

    expect(freeTrialTextResolver(route, routerStateSnapshot)).toEqual({
      key: "setUpFreePlanTrial",
      placeholders: [14, "Enterprise"],
    });
  });

  it("shows the Secrets Manager free header", () => {
    route.queryParams = {
      product: `${ProductType.SecretsManager}`,
      productTier: `${ProductTierType.Free}`,
    };

    expect(freeTrialTextResolver(route, routerStateSnapshot)).toEqual({
      key: "setUpFreeSecretsManagerOrganization",
    });
  });

  it("falls back to today's header when no tier is given", () => {
    route.queryParams = {
      product: `${ProductType.PasswordManager}`,
      trialLength: "0",
    };

    expect(freeTrialTextResolver(route, routerStateSnapshot)).toEqual({
      key: "continueSettingUpPasswordManager",
    });
  });
});
