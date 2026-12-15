import { ProductTierType, ProductType } from "@bitwarden/common/billing/enums";
import { Translation } from "@bitwarden/components";

import { TrialInitiationParams } from "./trial-initiation-params";

/** The plan-dependent copy shown across the trial initiation flow. */
export interface TrialInitiationCopy {
  header: Translation;
  orgStepName: Translation;
  orgStepDescription: Translation;
  nameFieldLabel: Translation;
  completionToast: Translation;
}

/** Display names for the plans the trial initiation flow names in its copy. */
const PlanName = Object.freeze({
  Enterprise: "Enterprise",
  Teams: "Teams",
  Families: "Families",
  SecretsManagerEnterprise: "Secrets Manager Enterprise",
  SecretsManagerTeams: "Secrets Manager Teams",
} as const);
type PlanName = (typeof PlanName)[keyof typeof PlanName];

/**
 * Returns the copy for the trial link's product, tier, and trial-or-buy mode
 * (a trial length of 0 is a direct purchase).
 */
export function getTrialInitiationCopy(params: TrialInitiationParams): TrialInitiationCopy {
  const { product, productTier, trialLength } = params;
  const trial = trialLength > 0;

  if (product === ProductType.SecretsManager) {
    switch (productTier) {
      case ProductTierType.Enterprise:
        return secretsManagerPlanCopy(PlanName.SecretsManagerEnterprise, PlanName.Enterprise);
      case ProductTierType.Teams:
        return secretsManagerPlanCopy(PlanName.SecretsManagerTeams, PlanName.Teams);
      case ProductTierType.Free:
        return {
          header: { key: "setUpFreeSecretsManagerOrganization" },
          ...genericStepCopy(),
          completionToast: { key: "secretsManagerAdded" },
        };
      default:
        return fallbackCopy();
    }
  }

  switch (productTier) {
    case ProductTierType.Enterprise:
      return passwordManagerOrganizationCopy(PlanName.Enterprise);
    case ProductTierType.Teams:
      return passwordManagerOrganizationCopy(PlanName.Teams);
    case ProductTierType.Families:
      return {
        header: planHeader(PlanName.Families),
        orgStepName: { key: "nameYourFamilyVault" },
        orgStepDescription: { key: "familyVaultNameDescription" },
        nameFieldLabel: { key: "vaultName" },
        completionToast: planToast(PlanName.Families),
      };
    default:
      return fallbackCopy();
  }

  function passwordManagerOrganizationCopy(
    plan: typeof PlanName.Enterprise | typeof PlanName.Teams,
  ): TrialInitiationCopy {
    return {
      header: planHeader(plan),
      orgStepName: { key: "nameYourPlanOrganization", placeholders: [plan] },
      orgStepDescription: { key: "organizationAndVaultUseThisName" },
      nameFieldLabel: { key: "organizationName" },
      completionToast: planToast(plan),
    };
  }

  function secretsManagerPlanCopy(
    plan: typeof PlanName.SecretsManagerEnterprise | typeof PlanName.SecretsManagerTeams,
    tier: typeof PlanName.Enterprise | typeof PlanName.Teams,
  ): TrialInitiationCopy {
    return {
      header: planHeader(plan),
      orgStepName: { key: "nameYourPlanOrganization", placeholders: [tier] },
      orgStepDescription: { key: "organizationUsesThisName" },
      nameFieldLabel: { key: "organizationName" },
      completionToast: planToast(plan),
    };
  }

  /** Copy for a product and tier with no plan-specific copy; keeps today's header. */
  function fallbackCopy(): TrialInitiationCopy {
    const header: Translation =
      product === ProductType.SecretsManager
        ? {
            key: trial
              ? "continueSettingUpFreeTrialSecretsManager"
              : "continueSettingUpSecretsManager",
          }
        : {
            key: trial
              ? "continueSettingUpFreeTrialPasswordManager"
              : "continueSettingUpPasswordManager",
          };

    return {
      header,
      ...genericStepCopy(),
      completionToast: trial ? trialToast() : { key: "organizationCreated" },
    };
  }

  function planHeader(plan: PlanName): Translation {
    return trial
      ? { key: "setUpFreePlanTrial", placeholders: [trialLength, plan] }
      : { key: "setUpPlan", placeholders: [plan] };
  }

  function planToast(plan: PlanName): Translation {
    return trial ? trialToast() : { key: "upgradedToPlan", placeholders: [plan] };
  }

  function trialToast(): Translation {
    return { key: "planTrialStarted", placeholders: [trialLength] };
  }
}

function genericStepCopy(): Pick<
  TrialInitiationCopy,
  "orgStepName" | "orgStepDescription" | "nameFieldLabel"
> {
  return {
    orgStepName: { key: "nameYourOrganization" },
    orgStepDescription: { key: "organizationUsesThisName" },
    nameFieldLabel: { key: "organizationName" },
  };
}
