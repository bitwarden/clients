import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";

import { ProductTierType, ProductType } from "@bitwarden/common/billing/enums";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { TrialInitiationCopy, TrialInitiationCopyService } from "./trial-initiation-copy.service";
import { TrialInitiationParams } from "./trial-initiation-params";

function params(overrides: Partial<TrialInitiationParams>): TrialInitiationParams {
  return {
    emailVerified: false,
    product: ProductType.PasswordManager,
    privilegedControlsRequested: false,
    trialLength: 14,
    paymentOptional: false,
    ...overrides,
  };
}

describe("TrialInitiationCopyService", () => {
  let i18nService: MockProxy<I18nService>;
  let service: TrialInitiationCopyService;

  beforeEach(() => {
    i18nService = mock<I18nService>();
    // Echo the key back so plan-name placeholders can be matched by key.
    i18nService.t.mockImplementation((key) => key);

    TestBed.configureTestingModule({
      providers: [TrialInitiationCopyService, { provide: I18nService, useValue: i18nService }],
    });
    service = TestBed.inject(TrialInitiationCopyService);
  });

  it.each<[string, Partial<TrialInitiationParams>, TrialInitiationCopy]>([
    [
      "Enterprise trial",
      { productTier: ProductTierType.Enterprise, trialLength: 14 },
      {
        header: { key: "setUpFreePlanTrial", placeholders: [14, "planNameEnterprise"] },
        orgStepName: { key: "nameYourPlanOrganization", placeholders: ["planNameEnterprise"] },
        orgStepDescription: { key: "organizationAndVaultUseThisName" },
        nameFieldLabel: { key: "organizationName" },
        paymentStepDescription: { key: "trialNoChargeUntilEnd" },
        completionToast: { key: "planTrialStarted", placeholders: [14] },
      },
    ],
    [
      "Teams buy",
      { productTier: ProductTierType.Teams, trialLength: 0 },
      {
        header: { key: "setUpPlan", placeholders: ["planNameTeams"] },
        orgStepName: { key: "nameYourPlanOrganization", placeholders: ["planNameTeams"] },
        orgStepDescription: { key: "organizationAndVaultUseThisName" },
        nameFieldLabel: { key: "organizationName" },
        paymentStepDescription: { key: "chargedToday" },
        completionToast: { key: "upgradedToPlan", placeholders: ["planNameTeams"] },
      },
    ],
    [
      "Families trial",
      { productTier: ProductTierType.Families, trialLength: 14 },
      {
        header: { key: "setUpFreePlanTrial", placeholders: [14, "planNameFamilies"] },
        orgStepName: { key: "nameYourFamilyVault" },
        orgStepDescription: { key: "familyVaultNameDescription" },
        nameFieldLabel: { key: "vaultName" },
        paymentStepDescription: { key: "trialNoChargeUntilEnd" },
        completionToast: { key: "planTrialStarted", placeholders: [14] },
      },
    ],
    [
      "Families buy",
      { productTier: ProductTierType.Families, trialLength: 0 },
      {
        header: { key: "setUpPlan", placeholders: ["planNameFamilies"] },
        orgStepName: { key: "nameYourFamilyVault" },
        orgStepDescription: { key: "familyVaultNameDescription" },
        nameFieldLabel: { key: "vaultName" },
        paymentStepDescription: { key: "chargedToday" },
        completionToast: { key: "upgradedToPlan", placeholders: ["planNameFamilies"] },
      },
    ],
    [
      "Secrets Manager Teams trial",
      { product: ProductType.SecretsManager, productTier: ProductTierType.Teams, trialLength: 14 },
      {
        header: { key: "setUpFreeSecretsManagerPlanTrial", placeholders: [14, "planNameTeams"] },
        orgStepName: { key: "nameYourPlanOrganization", placeholders: ["planNameTeams"] },
        orgStepDescription: { key: "organizationUsesThisName" },
        nameFieldLabel: { key: "organizationName" },
        paymentStepDescription: { key: "trialNoChargeUntilEnd" },
        completionToast: { key: "planTrialStarted", placeholders: [14] },
      },
    ],
    [
      "Secrets Manager Enterprise buy",
      {
        product: ProductType.SecretsManager,
        productTier: ProductTierType.Enterprise,
        trialLength: 0,
      },
      {
        header: { key: "setUpSecretsManagerPlan", placeholders: ["planNameEnterprise"] },
        orgStepName: { key: "nameYourPlanOrganization", placeholders: ["planNameEnterprise"] },
        orgStepDescription: { key: "organizationUsesThisName" },
        nameFieldLabel: { key: "organizationName" },
        paymentStepDescription: { key: "chargedToday" },
        completionToast: {
          key: "upgradedToSecretsManagerPlan",
          placeholders: ["planNameEnterprise"],
        },
      },
    ],
    [
      "Secrets Manager free",
      { product: ProductType.SecretsManager, productTier: ProductTierType.Free, trialLength: 14 },
      {
        header: { key: "setUpFreeSecretsManagerOrganization" },
        orgStepName: { key: "nameYourOrganization" },
        orgStepDescription: { key: "organizationUsesThisName" },
        nameFieldLabel: { key: "organizationName" },
        paymentStepDescription: { key: "trialNoChargeUntilEnd" },
        completionToast: { key: "secretsManagerAdded" },
      },
    ],
  ])("returns the %s copy", (_, overrides, expected) => {
    expect(service.getCopy(params(overrides))).toEqual(expected);
  });

  it("uses the link's trial length, not 14", () => {
    const copy = service.getCopy(params({ productTier: ProductTierType.Teams, trialLength: 30 }));

    expect(copy.header).toEqual({ key: "setUpFreePlanTrial", placeholders: [30, "planNameTeams"] });
    expect(copy.completionToast).toEqual({ key: "planTrialStarted", placeholders: [30] });
  });

  it("falls back to the product-level Password Manager header when no tier is given", () => {
    expect(service.getCopy(params({ trialLength: 14 })).header).toEqual({
      key: "continueSettingUpFreeTrialPasswordManager",
    });
    expect(service.getCopy(params({ trialLength: 0 })).header).toEqual({
      key: "continueSettingUpPasswordManager",
    });
  });

  it("falls back to the product-level Secrets Manager header for an uncovered tier", () => {
    const secretsManagerFamilies = {
      product: ProductType.SecretsManager,
      productTier: ProductTierType.Families,
    };

    expect(service.getCopy(params({ ...secretsManagerFamilies, trialLength: 14 })).header).toEqual({
      key: "continueSettingUpFreeTrialSecretsManager",
    });
    expect(service.getCopy(params({ ...secretsManagerFamilies, trialLength: 0 })).header).toEqual({
      key: "continueSettingUpSecretsManager",
    });
  });

  it("uses generic step copy for an uncovered tier", () => {
    const trial = service.getCopy(params({ productTier: ProductTierType.Free, trialLength: 14 }));
    const buy = service.getCopy(params({ productTier: ProductTierType.Free, trialLength: 0 }));

    expect(trial.orgStepName).toEqual({ key: "nameYourOrganization" });
    expect(trial.orgStepDescription).toEqual({ key: "organizationUsesThisName" });
    expect(trial.nameFieldLabel).toEqual({ key: "organizationName" });
    expect(trial.completionToast).toEqual({ key: "planTrialStarted", placeholders: [14] });
    expect(buy.completionToast).toEqual({ key: "organizationCreated" });
  });

  it("does not translate a plan name for an uncovered tier", () => {
    service.getCopy(params({ productTier: ProductTierType.Free, trialLength: 14 }));

    expect(i18nService.t).not.toHaveBeenCalled();
  });
});
