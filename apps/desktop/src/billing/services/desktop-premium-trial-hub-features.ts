import { inject } from "@angular/core";
import { combineLatest, map, Observable } from "rxjs";

import {
  PremiumTrialHubFeatures,
  PremiumTrialTopFeature,
  PremiumTrialTopFeatures,
} from "@bitwarden/angular/billing/components/premium-trial";
import { WhoCanAccessType } from "@bitwarden/common/tools/models/send-who-can-access-type";
import { SendType } from "@bitwarden/common/tools/send/types/send-type";
import { UserId } from "@bitwarden/common/types/guid";
import { SendPolicyService } from "@bitwarden/send-ui";

/**
 * The top features the trial-ended dialog lists in the desktop app. The desktop app has no health
 * reports, so it does not list them.
 */
export class DesktopPremiumTrialHubFeatures implements PremiumTrialHubFeatures {
  private readonly sendPolicyService = inject(SendPolicyService);

  // There is no screen for sharing by link; it is reached from an item's menu in the vault.
  private readonly shareViaLink = PremiumTrialTopFeatures.shareViaLink(["/vault"]);
  private readonly sendFiles = PremiumTrialTopFeatures.sendFiles(["/send"]);

  // The dialog is opened for the active account, and SendPolicyService reads the active account.
  topFeatures$(_userId: UserId): Observable<PremiumTrialTopFeature[]> {
    return combineLatest([
      this.sendPolicyService.disableSend$,
      this.sendPolicyService.allowedSendTypes$,
      this.sendPolicyService.whoCanAccess$,
    ]).pipe(
      map(([disableSend, allowedSendTypes, whoCanAccess]) => {
        if (disableSend) {
          return [];
        }
        // Sharing by link creates an item Send that opens without a password.
        const canShare =
          allowedSendTypes.includes(SendType.Item) &&
          whoCanAccess !== WhoCanAccessType.PasswordProtected;
        return [
          ...(canShare ? [this.shareViaLink] : []),
          ...(allowedSendTypes.includes(SendType.File) ? [this.sendFiles] : []),
        ];
      }),
    );
  }
}
