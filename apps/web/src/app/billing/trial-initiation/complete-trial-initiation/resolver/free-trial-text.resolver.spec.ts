import { TestBed } from "@angular/core/testing";
import { ActivatedRouteSnapshot, RouterStateSnapshot } from "@angular/router";
import { mock } from "jest-mock-extended";

import { ProductTierType, ProductType } from "@bitwarden/common/billing/enums";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { TrialInitiationCopyService } from "../trial-initiation-copy.service";

import { freeTrialTextResolver } from "./free-trial-text.resolver";

const route = {
  queryParams: {},
} as ActivatedRouteSnapshot;

const routerStateSnapshot = {} as RouterStateSnapshot;

const resolve = () =>
  TestBed.runInInjectionContext(() => freeTrialTextResolver(route, routerStateSnapshot));

describe("freeTrialTextResolver", () => {
  beforeEach(() => {
    route.queryParams = {};

    const i18nService = mock<I18nService>();
    // Echo the key back so plan-name placeholders can be matched by key.
    i18nService.t.mockImplementation((key) => key);

    TestBed.configureTestingModule({
      providers: [TrialInitiationCopyService, { provide: I18nService, useValue: i18nService }],
    });
  });

  it("shows the plan trial header", () => {
    route.queryParams = {
      product: `${ProductType.PasswordManager}`,
      productTier: `${ProductTierType.Teams}`,
      trialLength: "14",
    };

    expect(resolve()).toEqual({
      key: "setUpFreePlanTrial",
      placeholders: [14, "planNameTeams"],
    });
  });

  it("shows the Enterprise trial header for a Privileged Controls link", () => {
    route.queryParams = {
      product: `${ProductType.PasswordManager},${ProductType.PrivilegedControls}`,
      productTier: `${ProductTierType.Enterprise}`,
    };

    expect(resolve()).toEqual({
      key: "setUpFreePlanTrial",
      placeholders: [14, "planNameEnterprise"],
    });
  });

  it("shows the Secrets Manager free header", () => {
    route.queryParams = {
      product: `${ProductType.SecretsManager}`,
      productTier: `${ProductTierType.Free}`,
    };

    expect(resolve()).toEqual({
      key: "setUpFreeSecretsManagerOrganization",
    });
  });

  it("falls back to the product-level header when no tier is given", () => {
    route.queryParams = {
      product: `${ProductType.PasswordManager}`,
      trialLength: "0",
    };

    expect(resolve()).toEqual({
      key: "continueSettingUpPasswordManager",
    });
  });
});
