import { PremiumUpgradeNudgeOptions } from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";

export const FILE_SEND_NUDGE_OPTIONS: PremiumUpgradeNudgeOptions = {
  titleKey: "fileSendUpgradeTitle",
  descriptionKey: "fileSendUpgradeDescription",
  unlockedFeatureKeys: [
    "fileSendUnlockEncrypted",
    "fileSendUnlockExpiringLinks",
    "fileSendUnlockSize",
  ],
  checkoutFeatureNameKey: "fileSendFeatureName",
};
