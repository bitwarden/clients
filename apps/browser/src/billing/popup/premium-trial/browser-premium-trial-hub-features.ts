import { inject } from "@angular/core";
import { map, Observable } from "rxjs";

import {
  PremiumTrialHubFeatures,
  PremiumTrialTopFeature,
  PremiumTrialTopFeatures,
} from "@bitwarden/angular/billing/components/premium-trial";
import { UserId } from "@bitwarden/common/types/guid";

import { HealthAccessService } from "../../../dirt/health/popup/services/health-access.service";

/** The trial hub's top features in the browser extension. */
export class BrowserPremiumTrialHubFeatures implements PremiumTrialHubFeatures {
  private readonly healthAccessService = inject(HealthAccessService);

  private readonly health = PremiumTrialTopFeatures.health(["/tabs/health"]);
  // There is no screen for sharing by link; it is reached from an item's menu in the vault.
  private readonly shareViaLink = PremiumTrialTopFeatures.shareViaLink(["/tabs/vault"]);
  private readonly sendFiles = PremiumTrialTopFeatures.sendFiles(["/tabs/send"]);

  topFeatures$(userId: UserId): Observable<PremiumTrialTopFeature[]> {
    // Health has its own availability rules (a feature flag, and no organization above Free or
    // Families), separate from the trial. Its route guard turns away anyone who fails them, so
    // Health is only offered to users who can open it.
    return this.healthAccessService
      .healthEnabled$(userId)
      .pipe(
        map((healthEnabled) =>
          healthEnabled
            ? [this.health, this.shareViaLink, this.sendFiles]
            : [this.shareViaLink, this.sendFiles],
        ),
      );
  }
}
