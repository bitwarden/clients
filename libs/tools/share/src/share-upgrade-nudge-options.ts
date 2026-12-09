import { PremiumUpgradeNudgeOptions } from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";

/** The upgrade nudge shown when a free user chooses "Share via link". */
export const SHARE_NUDGE_OPTIONS: PremiumUpgradeNudgeOptions = {
  titleKey: "shareUpgradeTitle",
  descriptionKey: "shareUpgradeDescription",
  checkoutFeatureNameKey: "shareFeatureName",
};
