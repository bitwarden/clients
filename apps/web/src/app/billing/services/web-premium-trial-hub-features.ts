import { inject } from "@angular/core";
import { map, Observable } from "rxjs";

import {
  PremiumTrialHubFeatures,
  PremiumTrialTopFeature,
  PremiumTrialTopFeatures,
} from "@bitwarden/angular/billing/components/premium-trial";
import { UserId } from "@bitwarden/common/types/guid";
import { SendPolicyService } from "@bitwarden/send-ui";

/** The top features the trial-ended dialog lists in the web vault. */
export class WebPremiumTrialHubFeatures implements PremiumTrialHubFeatures {
  private readonly sendPolicyService = inject(SendPolicyService);

  private readonly health = PremiumTrialTopFeatures.health(["/reports"]);
  // There is no screen for sharing by link; it is reached from an item's menu in the vault.
  private readonly shareViaLink = PremiumTrialTopFeatures.shareViaLink(["/vault"]);
  private readonly sendFiles = PremiumTrialTopFeatures.sendFiles(["/sends"]);

  // The web vault opens one account at a time, and SendPolicyService reads the active account.
  topFeatures$(_userId: UserId): Observable<PremiumTrialTopFeature[]> {
    // The navigation hides Send when a policy turns it off, so the dialog does not list it either.
    return this.sendPolicyService.disableSend$.pipe(
      map((disableSend) =>
        disableSend
          ? [this.health, this.shareViaLink]
          : [this.health, this.shareViaLink, this.sendFiles],
      ),
    );
  }
}
