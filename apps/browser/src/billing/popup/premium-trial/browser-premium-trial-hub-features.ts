import { inject } from "@angular/core";
import { combineLatest, map, Observable, of } from "rxjs";

import {
  PremiumTrialExploreFeature,
  PremiumTrialExploreFeatures,
  PremiumTrialHubFeatures,
  PremiumTrialTopFeature,
  PremiumTrialTopFeatures,
} from "@bitwarden/angular/billing/components/premium-trial";
import { UserId } from "@bitwarden/common/types/guid";

import { PremiumTrialFeature, PremiumTrialProgressService } from "./premium-trial-progress.service";

/** The trial hub's features in the browser extension. */
export class BrowserPremiumTrialHubFeatures implements PremiumTrialHubFeatures {
  private readonly premiumTrialProgressService = inject(PremiumTrialProgressService);

  private readonly top: Record<PremiumTrialFeature, PremiumTrialTopFeature> = {
    [PremiumTrialFeature.Health]: PremiumTrialTopFeatures.health(["/tabs/health"]),
    // There is no screen for sharing by link; it is reached from an item's menu in the vault.
    [PremiumTrialFeature.ShareViaLink]: PremiumTrialTopFeatures.shareViaLink(["/tabs/vault"]),
    [PremiumTrialFeature.SendFiles]: PremiumTrialTopFeatures.sendFiles(["/tabs/send"]),
  };

  private readonly exploreMore = [
    // Attachments are added from an item's edit screen, so this leads to the vault.
    PremiumTrialExploreFeatures.fileAttachments(["/tabs/vault"]),
    PremiumTrialExploreFeatures.archive(["/archive"]),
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

  exploreMoreFeatures$(): Observable<PremiumTrialExploreFeature[]> {
    return of(this.exploreMore);
  }
}
