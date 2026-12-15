import { ProductTierType, ProductType } from "@bitwarden/common/billing/enums";

import { getTrialInitiationCopy, TrialInitiationCopy } from "./trial-initiation-copy";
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

describe("getTrialInitiationCopy", () => {
  it.each<[string, Partial<TrialInitiationParams>, TrialInitiationCopy]>([
    [
      "Enterprise trial",
      { productTier: ProductTierType.Enterprise, trialLength: 14 },
      {
        header: { key: "setUpFreePlanTrial", placeholders: [14, "Enterprise"] },
        orgStepName: { key: "nameYourPlanOrganization", placeholders: ["Enterprise"] },
        orgStepDescription: { key: "organizationAndVaultUseThisName" },
        nameFieldLabel: { key: "organizationName" },
        completionToast: { key: "planTrialStarted", placeholders: [14] },
      },
    ],
    [
      "Teams buy",
      { productTier: ProductTierType.Teams, trialLength: 0 },
      {
        header: { key: "setUpPlan", placeholders: ["Teams"] },
        orgStepName: { key: "nameYourPlanOrganization", placeholders: ["Teams"] },
        orgStepDescription: { key: "organizationAndVaultUseThisName" },
        nameFieldLabel: { key: "organizationName" },
        completionToast: { key: "upgradedToPlan", placeholders: ["Teams"] },
      },
    ],
    [
      "Families trial",
      { productTier: ProductTierType.Families, trialLength: 14 },
      {
        header: { key: "setUpFreePlanTrial", placeholders: [14, "Families"] },
        orgStepName: { key: "nameYourFamilyVault" },
        orgStepDescription: { key: "familyVaultNameDescription" },
        nameFieldLabel: { key: "vaultName" },
        completionToast: { key: "planTrialStarted", placeholders: [14] },
      },
    ],
    [
      "Families buy",
      { productTier: ProductTierType.Families, trialLength: 0 },
      {
        header: { key: "setUpPlan", placeholders: ["Families"] },
        orgStepName: { key: "nameYourFamilyVault" },
        orgStepDescription: { key: "familyVaultNameDescription" },
        nameFieldLabel: { key: "vaultName" },
        completionToast: { key: "upgradedToPlan", placeholders: ["Families"] },
      },
    ],
    [
      "Secrets Manager Teams trial",
      { product: ProductType.SecretsManager, productTier: ProductTierType.Teams, trialLength: 14 },
      {
        header: { key: "setUpFreePlanTrial", placeholders: [14, "Secrets Manager Teams"] },
        orgStepName: { key: "nameYourPlanOrganization", placeholders: ["Teams"] },
        orgStepDescription: { key: "organizationUsesThisName" },
        nameFieldLabel: { key: "organizationName" },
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
        header: { key: "setUpPlan", placeholders: ["Secrets Manager Enterprise"] },
        orgStepName: { key: "nameYourPlanOrganization", placeholders: ["Enterprise"] },
        orgStepDescription: { key: "organizationUsesThisName" },
        nameFieldLabel: { key: "organizationName" },
        completionToast: { key: "upgradedToPlan", placeholders: ["Secrets Manager Enterprise"] },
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
        completionToast: { key: "secretsManagerAdded" },
      },
    ],
  ])("returns the %s copy", (_, overrides, expected) => {
    expect(getTrialInitiationCopy(params(overrides))).toEqual(expected);
  });

  it("uses the link's trial length, not 14", () => {
    const copy = getTrialInitiationCopy(
      params({ productTier: ProductTierType.Teams, trialLength: 30 }),
    );

    expect(copy.header).toEqual({ key: "setUpFreePlanTrial", placeholders: [30, "Teams"] });
    expect(copy.completionToast).toEqual({ key: "planTrialStarted", placeholders: [30] });
  });

  it("falls back to today's Password Manager header when no tier is given", () => {
    expect(getTrialInitiationCopy(params({ trialLength: 14 })).header).toEqual({
      key: "continueSettingUpFreeTrialPasswordManager",
    });
    expect(getTrialInitiationCopy(params({ trialLength: 0 })).header).toEqual({
      key: "continueSettingUpPasswordManager",
    });
  });

  it("falls back to today's Secrets Manager header for an uncovered tier", () => {
    const secretsManagerFamilies = {
      product: ProductType.SecretsManager,
      productTier: ProductTierType.Families,
    };

    expect(
      getTrialInitiationCopy(params({ ...secretsManagerFamilies, trialLength: 14 })).header,
    ).toEqual({ key: "continueSettingUpFreeTrialSecretsManager" });
    expect(
      getTrialInitiationCopy(params({ ...secretsManagerFamilies, trialLength: 0 })).header,
    ).toEqual({ key: "continueSettingUpSecretsManager" });
  });

  it("uses generic step copy for an uncovered tier", () => {
    const trial = getTrialInitiationCopy(
      params({ productTier: ProductTierType.Free, trialLength: 14 }),
    );
    const buy = getTrialInitiationCopy(
      params({ productTier: ProductTierType.Free, trialLength: 0 }),
    );

    expect(trial.orgStepName).toEqual({ key: "nameYourOrganization" });
    expect(trial.orgStepDescription).toEqual({ key: "organizationUsesThisName" });
    expect(trial.nameFieldLabel).toEqual({ key: "organizationName" });
    expect(trial.completionToast).toEqual({ key: "planTrialStarted", placeholders: [14] });
    expect(buy.completionToast).toEqual({ key: "organizationCreated" });
  });
});
