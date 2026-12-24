import { inject } from "@angular/core";
import { combineLatest, map, Observable } from "rxjs";

import {
  PremiumTrialHubFeatures,
  PremiumTrialTopFeature,
  PremiumTrialTopFeatures,
} from "@bitwarden/angular/billing/components/premium-trial";
import { SendType } from "@bitwarden/common/tools/send/types/send-type";
import { UserId } from "@bitwarden/common/types/guid";
import { SendPolicyService } from "@bitwarden/send-ui";

import { HealthAccessService } from "../../../dirt/health/popup/services/health-access.service";

/** The trial hub's top features in the browser extension. */
export class BrowserPremiumTrialHubFeatures implements PremiumTrialHubFeatures {
  private readonly healthAccessService = inject(HealthAccessService);
  private readonly sendPolicyService = inject(SendPolicyService);

  private readonly health = PremiumTrialTopFeatures.health(["/tabs/health"]);
  // There is no screen for sharing by link; it is reached from an item's menu in the vault.
  private readonly shareViaLink = PremiumTrialTopFeatures.shareViaLink(["/tabs/vault"]);
  private readonly sendFiles = PremiumTrialTopFeatures.sendFiles(["/tabs/send"]);

  topFeatures$(userId: UserId): Observable<PremiumTrialTopFeature[]> {
    // Health has its own availability rules (a feature flag, and no organization above Free or
    // Families), separate from the trial. Its route guard turns away anyone who fails them, so
    // Health is only offered to users who can open it. Each Send feature is offered only when the
    // Send policy allows its type.
    return combineLatest([
      this.healthAccessService.healthEnabled$(userId),
      this.sendPolicyService.disableSend$,
      this.sendPolicyService.allowedSendTypes$,
    ]).pipe(
      map(([healthEnabled, disableSend, allowedSendTypes]) => [
        ...(healthEnabled ? [this.health] : []),
        ...(!disableSend && allowedSendTypes.includes(SendType.Item) ? [this.shareViaLink] : []),
        ...(!disableSend && allowedSendTypes.includes(SendType.File) ? [this.sendFiles] : []),
      ]),
    );
  }
}
