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

import { HealthAccessService } from "../../../dirt/health/popup/services/health-access.service";

import { PremiumTrialProgressService } from "./premium-trial-progress.service";

/** The trial hub's features in the browser extension. */
export class BrowserPremiumTrialHubFeatures implements PremiumTrialHubFeatures {
  private readonly healthAccessService = inject(HealthAccessService);
  private readonly premiumTrialProgressService = inject(PremiumTrialProgressService);

  private readonly health = PremiumTrialTopFeatures.health(["/tabs/health"]);
  // There is no screen for sharing by link; it is reached from an item's menu in the vault.
  private readonly shareViaLink = PremiumTrialTopFeatures.shareViaLink(["/tabs/vault"]);
  private readonly sendFiles = PremiumTrialTopFeatures.sendFiles(["/tabs/send"]);

  private readonly exploreMore = [
    // Attachments are added from an item's edit screen, so this leads to the vault.
    PremiumTrialExploreFeatures.fileAttachments(["/tabs/vault"]),
    PremiumTrialExploreFeatures.archive(["/archive"]),
    PremiumTrialExploreFeatures.verificationCodes(),
    PremiumTrialExploreFeatures.emergencyAccess(),
    PremiumTrialExploreFeatures.prioritySupport(),
  ];

  topFeatures$(userId: UserId): Observable<PremiumTrialTopFeature[]> {
    // Health has its own availability rules (a feature flag, and no organization above Free or
    // Families), separate from the trial. Its route guard turns away anyone who fails them, so
    // Health is only offered to users who can open it.
    return combineLatest([
      this.healthAccessService.healthEnabled$(userId),
      this.premiumTrialProgressService.progress$(userId),
    ]).pipe(
      map(([healthEnabled, progress]) => [
        ...(healthEnabled ? [{ ...this.health, completed: progress.health }] : []),
        { ...this.shareViaLink, completed: progress.shareViaLink },
        { ...this.sendFiles, completed: progress.sendFiles },
      ]),
    );
  }

  exploreMoreFeatures$(): Observable<PremiumTrialExploreFeature[]> {
    return of(this.exploreMore);
  }
}
