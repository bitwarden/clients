import { PremiumUpgradeNudgeOptions } from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";

export const ARCHIVE_NUDGE_OPTIONS: PremiumUpgradeNudgeOptions = {
  titleKey: "archiveUpgradeTitle",
  descriptionKey: "archiveUpgradeDescription",
  checkoutFeatureNameKey: "archiveFeatureName",
};

export const ATTACHMENTS_NUDGE_OPTIONS: PremiumUpgradeNudgeOptions = {
  titleKey: "attachmentsUpgradeTitle",
  descriptionKey: "attachmentsUpgradeDescription",
  unlockedFeatureKeys: [
    "attachmentsUnlockIds",
    "attachmentsUnlockReceipts",
    "attachmentsUnlockTaxForms",
  ],
  checkoutFeatureNameKey: "attachmentsFeatureName",
};

export const TOTP_NUDGE_OPTIONS: PremiumUpgradeNudgeOptions = {
  titleKey: "totpUpgradeTitle",
  descriptionKey: "totpUpgradeDescription",
  image: "totp",
  checkoutFeatureNameKey: "totpFeatureName",
};
