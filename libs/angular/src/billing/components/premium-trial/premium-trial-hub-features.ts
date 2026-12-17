import { Observable } from "rxjs";

import { UserId } from "@bitwarden/common/types/guid";

/** One of the premium features the trial hub suggests trying first. */
export type PremiumTrialTopFeature = {
  titleKey: string;
  descriptionKey: string;
  /** Where selecting the feature takes the user. */
  route: string[];
  testId: string;
  /**
   * Whether the user has tried the feature during the trial. The hub greys out a tried feature and
   * marks it "Completed". Left unset by a client that does not track this.
   */
  completed?: boolean;
};

/** One of the other premium features the hub offers once every top feature has been tried. */
export type PremiumTrialExploreFeature = {
  titleKey: string;
  descriptionKey: string;
  testId: string;
  /** Where selecting the feature takes the user, for a feature that can be tried in this client. */
  route?: string[];
  /** The user has tried the feature. Only for a feature whose use this client can see. */
  completed?: boolean;
  /** A help article about the feature, for one that cannot be tried from the hub. */
  learnMoreUrl?: string;
};

/**
 * Supplies the trial hub's "Top Premium features" for one client. Each client has its own routes,
 * and not every feature exists or is available on every client, so each provides its own list.
 */
export abstract class PremiumTrialHubFeatures {
  /** The features to offer this user, in display order. Leave out any the user cannot open. */
  abstract topFeatures$(userId: UserId): Observable<PremiumTrialTopFeature[]>;

  /**
   * The features for the "Explore more" section, which replaces "Also included in your trial" once
   * every top feature is completed. Optional: a client that does not supply it keeps "Also
   * included".
   */
  exploreMoreFeatures$?(userId: UserId): Observable<PremiumTrialExploreFeature[]>;

  /**
   * Runs when an "Explore more" feature is selected, after the hub closes and before the
   * feature's route opens. Optional: for a client that introduces the feature itself, such as
   * with a coach mark.
   */
  openExploreFeature?(feature: PremiumTrialExploreFeature): void | Promise<void>;
}

/** The shared wording for each feature; a client adds the route. */
export const PremiumTrialTopFeatures = Object.freeze({
  health: (route: string[]): PremiumTrialTopFeature => ({
    titleKey: "premiumTrialHealthReports",
    descriptionKey: "premiumTrialHealthReportsDesc",
    route,
    testId: "premium-trial-hub-health",
  }),
  shareViaLink: (route: string[]): PremiumTrialTopFeature => ({
    titleKey: "premiumTrialShareViaLink",
    descriptionKey: "premiumTrialShareViaLinkDesc",
    route,
    testId: "premium-trial-hub-share",
  }),
  sendFiles: (route: string[]): PremiumTrialTopFeature => ({
    titleKey: "premiumTrialSendFiles",
    descriptionKey: "premiumTrialSendFilesDesc",
    route,
    testId: "premium-trial-hub-send",
  }),
});

/** The shared wording for each "Explore more" feature; a client adds the route where it has one. */
export const PremiumTrialExploreFeatures = Object.freeze({
  fileAttachments: (route: string[]): PremiumTrialExploreFeature => ({
    titleKey: "premiumTrialFileAttachments",
    descriptionKey: "premiumTrialFileAttachmentsDesc",
    testId: "premium-trial-hub-explore-attachments",
    route,
  }),
  archive: (route: string[]): PremiumTrialExploreFeature => ({
    titleKey: "premiumTrialArchive",
    descriptionKey: "premiumTrialArchiveDesc",
    testId: "premium-trial-hub-explore-archive",
    route,
  }),
  verificationCodes: (): PremiumTrialExploreFeature => ({
    titleKey: "premiumTrialVerificationCodes",
    descriptionKey: "premiumTrialVerificationCodesDesc",
    testId: "premium-trial-hub-explore-totp",
    learnMoreUrl: "https://bitwarden.com/help/integrated-authenticator/",
  }),
  emergencyAccess: (): PremiumTrialExploreFeature => ({
    titleKey: "premiumTrialEmergencyAccess",
    descriptionKey: "premiumTrialEmergencyAccessDesc",
    testId: "premium-trial-hub-explore-emergency-access",
    learnMoreUrl: "https://bitwarden.com/help/emergency-access/",
  }),
  prioritySupport: (): PremiumTrialExploreFeature => ({
    titleKey: "premiumTrialPrioritySupport",
    descriptionKey: "premiumTrialPrioritySupportDesc",
    testId: "premium-trial-hub-explore-support",
    learnMoreUrl: "https://bitwarden.com/contact/",
  }),
});
