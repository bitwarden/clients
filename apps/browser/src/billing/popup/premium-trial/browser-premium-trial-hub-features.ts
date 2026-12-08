import { inject } from "@angular/core";
import { combineLatest, map, Observable } from "rxjs";

import {
  PremiumTrialExploreFeature,
  PremiumTrialExploreFeatures,
  PremiumTrialHubFeatures,
  PremiumTrialTopFeature,
  PremiumTrialTopFeatures,
} from "@bitwarden/angular/billing/components/premium-trial";
import { UserId } from "@bitwarden/common/types/guid";

import { PremiumTrialFeature, PremiumTrialProgressService } from "./premium-trial-progress.service";
import {
  PremiumTrialExploreCoachMark,
  PremiumTrialTourService,
} from "./premium-trial-tour.service";

/** The trial hub's features in the browser extension. */
export class BrowserPremiumTrialHubFeatures implements PremiumTrialHubFeatures {
  private readonly premiumTrialProgressService = inject(PremiumTrialProgressService);
  private readonly premiumTrialTourService = inject(PremiumTrialTourService);

  private readonly top: Record<PremiumTrialFeature, PremiumTrialTopFeature> = {
    [PremiumTrialFeature.Health]: PremiumTrialTopFeatures.health(["/tabs/health"]),
    // There is no screen for sharing by link; it is reached from an item's menu in the vault.
    [PremiumTrialFeature.ShareViaLink]: PremiumTrialTopFeatures.shareViaLink(["/tabs/vault"]),
    [PremiumTrialFeature.SendFiles]: PremiumTrialTopFeatures.sendFiles(["/tabs/send"]),
  };

  // Neither has a screen of its own to open: attachments are added from an item's edit screen and
  // an item is archived from its menu. Each leads to the vault, where a coach mark points the way.
  private readonly fileAttachments: PremiumTrialExploreFeature = {
    ...PremiumTrialExploreFeatures.fileAttachments(["/tabs/vault"]),
    beforeOpen: () =>
      this.premiumTrialTourService.request(PremiumTrialExploreCoachMark.FileAttachments),
  };
  private readonly archive: PremiumTrialExploreFeature = {
    ...PremiumTrialExploreFeatures.archive(["/tabs/vault"]),
    beforeOpen: () => this.premiumTrialTourService.request(PremiumTrialExploreCoachMark.Archive),
  };

  private readonly learnMore = [
    PremiumTrialExploreFeatures.verificationCodes(),
    PremiumTrialExploreFeatures.emergencyAccess(),
    PremiumTrialExploreFeatures.prioritySupport(),
  ];

  topFeatures$(userId: UserId): Observable<PremiumTrialTopFeature[]> {
    // A feature the user cannot open is left out: its route guard or menu would turn them away.
    return combineLatest([
      this.premiumTrialProgressService.availableFeatures$(userId),
      this.premiumTrialProgressService.progress$(userId),
    ]).pipe(
      map(([available, progress]) =>
        available.map((feature) => ({ ...this.top[feature], completed: progress[feature] })),
      ),
    );
  }

  exploreMoreFeatures$(userId: UserId): Observable<PremiumTrialExploreFeature[]> {
    return this.premiumTrialProgressService
      .progress$(userId)
      .pipe(
        map((progress) => [
          { ...this.fileAttachments, completed: progress.fileAttachments },
          { ...this.archive, completed: progress.archive },
          ...this.learnMore,
        ]),
      );
  }
}
