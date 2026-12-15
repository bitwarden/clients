import { inject, Injectable } from "@angular/core";

import { ProductTierType, ProductType } from "@bitwarden/common/billing/enums";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { Translation } from "@bitwarden/components";

import { TrialInitiationParams } from "./trial-initiation-params";

/** The plan-dependent copy shown across the trial initiation flow. */
export interface TrialInitiationCopy {
  header: Translation;
  orgStepName: Translation;
  orgStepDescription: Translation;
  nameFieldLabel: Translation;
  paymentStepDescription: Translation;
  completionToast: Translation;
}

type PaidTier = typeof ProductTierType.Enterprise | typeof ProductTierType.Teams;
type NamedTier = PaidTier | typeof ProductTierType.Families;

const planNameKey: Record<NamedTier, string> = {
  [ProductTierType.Enterprise]: "planNameEnterprise",
  [ProductTierType.Teams]: "planNameTeams",
  [ProductTierType.Families]: "planNameFamilies",
};

/**
 * Chooses the trial initiation copy for a trial link's product, tier, and trial-or-buy mode
 * (a trial length of 0 is a direct purchase).
 */
@Injectable()
export class TrialInitiationCopyService {
  private readonly i18nService = inject(I18nService);

  getCopy(params: TrialInitiationParams): TrialInitiationCopy {
    const { product, productTier, trialLength } = params;

    if (product === ProductType.SecretsManager) {
      switch (productTier) {
        case ProductTierType.Enterprise:
        case ProductTierType.Teams:
          return this.secretsManagerPlanCopy(productTier, trialLength);
        case ProductTierType.Free:
          return this.secretsManagerFreeCopy(trialLength);
        default:
          return this.fallbackCopy(product, trialLength);
      }
    }

    switch (productTier) {
      case ProductTierType.Enterprise:
      case ProductTierType.Teams:
        return this.organizationPlanCopy(productTier, trialLength);
      case ProductTierType.Families:
        return this.familiesCopy(trialLength);
      default:
        return this.fallbackCopy(product, trialLength);
    }
  }

  private organizationPlanCopy(tier: PaidTier, trialLength: number): TrialInitiationCopy {
    const plan = this.translatedPlanName(tier);
    return {
      header: this.planHeader(plan, trialLength),
      orgStepName: { key: "nameYourPlanOrganization", placeholders: [plan] },
      orgStepDescription: { key: "organizationAndVaultUseThisName" },
      nameFieldLabel: { key: "organizationName" },
      paymentStepDescription: this.paymentStepDescription(trialLength),
      completionToast: this.planToast(plan, trialLength),
    };
  }

  private familiesCopy(trialLength: number): TrialInitiationCopy {
    const plan = this.translatedPlanName(ProductTierType.Families);
    return {
      header: this.planHeader(plan, trialLength),
      orgStepName: { key: "nameYourFamilyVault" },
      orgStepDescription: { key: "familyVaultNameDescription" },
      nameFieldLabel: { key: "vaultName" },
      paymentStepDescription: this.paymentStepDescription(trialLength),
      completionToast: this.planToast(plan, trialLength),
    };
  }

  private secretsManagerPlanCopy(tier: PaidTier, trialLength: number): TrialInitiationCopy {
    const plan = this.translatedPlanName(tier);
    return {
      header:
        trialLength > 0
          ? { key: "setUpFreeSecretsManagerPlanTrial", placeholders: [trialLength, plan] }
          : { key: "setUpSecretsManagerPlan", placeholders: [plan] },
      orgStepName: { key: "nameYourPlanOrganization", placeholders: [plan] },
      orgStepDescription: { key: "organizationUsesThisName" },
      nameFieldLabel: { key: "organizationName" },
      paymentStepDescription: this.paymentStepDescription(trialLength),
      completionToast:
        trialLength > 0
          ? this.trialToast(trialLength)
          : { key: "upgradedToSecretsManagerPlan", placeholders: [plan] },
    };
  }

  private secretsManagerFreeCopy(trialLength: number): TrialInitiationCopy {
    return {
      header: { key: "setUpFreeSecretsManagerOrganization" },
      ...this.genericStepCopy(trialLength),
      completionToast: { key: "secretsManagerAdded" },
    };
  }

  /**
   * Copy for a link with no plan tier, or a tier with no plan-specific copy. The header stays at
   * the product level ("Continue setting up Bitwarden Password Manager" or "… Secrets Manager",
   * with "your free trial of" for a trial) because there is no plan name to show.
   */
  private fallbackCopy(product: ProductType, trialLength: number): TrialInitiationCopy {
    const trial = trialLength > 0;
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
      ...this.genericStepCopy(trialLength),
      completionToast: trial ? this.trialToast(trialLength) : { key: "organizationCreated" },
    };
  }

  private genericStepCopy(
    trialLength: number,
  ): Pick<
    TrialInitiationCopy,
    "orgStepName" | "orgStepDescription" | "nameFieldLabel" | "paymentStepDescription"
  > {
    return {
      orgStepName: { key: "nameYourOrganization" },
      orgStepDescription: { key: "organizationUsesThisName" },
      nameFieldLabel: { key: "organizationName" },
      paymentStepDescription: this.paymentStepDescription(trialLength),
    };
  }

  private planHeader(plan: string, trialLength: number): Translation {
    return trialLength > 0
      ? { key: "setUpFreePlanTrial", placeholders: [trialLength, plan] }
      : { key: "setUpPlan", placeholders: [plan] };
  }

  private planToast(plan: string, trialLength: number): Translation {
    return trialLength > 0
      ? this.trialToast(trialLength)
      : { key: "upgradedToPlan", placeholders: [plan] };
  }

  private trialToast(trialLength: number): Translation {
    return { key: "planTrialStarted", placeholders: [trialLength] };
  }

  private paymentStepDescription(trialLength: number): Translation {
    return { key: trialLength > 0 ? "trialNoChargeUntilEnd" : "chargedToday" };
  }

  /**
   * Translates the plan name now so it can fill the `$PLAN$` placeholder; placeholder values are
   * inserted as-is when the surrounding copy is translated later.
   */
  private translatedPlanName(tier: NamedTier): string {
    return this.i18nService.t(planNameKey[tier]);
  }
}
