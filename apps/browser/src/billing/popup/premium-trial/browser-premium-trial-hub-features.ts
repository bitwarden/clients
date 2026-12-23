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

import {
  PremiumTrialTourStop,
  PremiumTrialProgressService,
} from "./premium-trial-progress.service";

/** The trial hub's features in the browser extension. */
export class BrowserPremiumTrialHubFeatures implements PremiumTrialHubFeatures {
  private readonly premiumTrialProgressService = inject(PremiumTrialProgressService);

  private readonly top: Record<PremiumTrialTourStop, PremiumTrialTopFeature> = {
    [PremiumTrialTourStop.Health]: PremiumTrialTopFeatures.health(["/tabs/health"]),
    // There is no screen for sharing by link; it is reached from an item's menu in the vault.
    [PremiumTrialTourStop.ShareViaLink]: PremiumTrialTopFeatures.shareViaLink(["/tabs/vault"]),
    [PremiumTrialTourStop.SendFiles]: PremiumTrialTopFeatures.sendFiles(["/tabs/send"]),
  };

  // Attachments are added from an item's edit screen, so this leads to the vault.
  private readonly fileAttachments = PremiumTrialExploreFeatures.fileAttachments(["/tabs/vault"]);
  private readonly archive = PremiumTrialExploreFeatures.archive(["/archive"]);

  private readonly verificationCodes = PremiumTrialExploreFeatures.verificationCodes();

  private readonly learnMore = [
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
          { ...this.verificationCodes, completed: progress.verificationCodes },
          ...this.learnMore,
        ]),
      );
  }
}
