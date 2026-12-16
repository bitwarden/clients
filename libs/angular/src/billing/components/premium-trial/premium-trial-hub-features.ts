import { Observable } from "rxjs";

import { UserId } from "@bitwarden/common/types/guid";

/** One of the premium features the trial hub suggests trying first. */
export type PremiumTrialTopFeature = {
  titleKey: string;
  descriptionKey: string;
  /** Where selecting the feature takes the user. */
  route: string[];
  testId: string;
};

/**
 * Supplies the trial hub's "Top Premium features" for one client. Each client has its own routes,
 * and not every feature exists or is available on every client, so each provides its own list.
 */
export abstract class PremiumTrialHubFeatures {
  /** The features to offer this user, in display order. Leave out any the user cannot open. */
  abstract topFeatures$(userId: UserId): Observable<PremiumTrialTopFeature[]>;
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
