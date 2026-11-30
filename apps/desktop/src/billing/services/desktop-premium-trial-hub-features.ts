import { inject } from "@angular/core";
import { map, Observable } from "rxjs";

import {
  PremiumTrialHubFeatures,
  PremiumTrialTopFeature,
  PremiumTrialTopFeatures,
} from "@bitwarden/angular/billing/components/premium-trial";
import { UserId } from "@bitwarden/common/types/guid";
import { SendPolicyService } from "@bitwarden/send-ui";

/**
 * The trial hub's top features in the desktop app. The desktop app has no health reports, so the
 * hub does not offer them.
 */
export class DesktopPremiumTrialHubFeatures implements PremiumTrialHubFeatures {
  private readonly sendPolicyService = inject(SendPolicyService);

  // There is no screen for sharing by link; it is reached from an item's menu in the vault.
  private readonly shareViaLink = PremiumTrialTopFeatures.shareViaLink(["/vault"]);
  private readonly sendFiles = PremiumTrialTopFeatures.sendFiles(["/send"]);

  // The hub is opened for the active account, and SendPolicyService reads the active account.
  topFeatures$(_userId: UserId): Observable<PremiumTrialTopFeature[]> {
    // The navigation hides Send when a policy turns it off, so the hub does not offer it either.
    return this.sendPolicyService.disableSend$.pipe(
      map((disableSend) =>
        disableSend ? [this.shareViaLink] : [this.shareViaLink, this.sendFiles],
      ),
    );
  }
}
