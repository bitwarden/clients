import { inject } from "@angular/core";
import { combineLatest, map, Observable, of } from "rxjs";

import {
  PremiumTrialExploreFeature,
  PremiumTrialExploreFeatures,
  PremiumTrialHubFeatures,
  PremiumTrialTopFeature,
  PremiumTrialTopFeatures,
} from "@bitwarden/angular/billing/components/premium-trial";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { WhoCanAccessType } from "@bitwarden/common/tools/models/send-who-can-access-type";
import { SendType } from "@bitwarden/common/tools/send/types/send-type";
import { UserId } from "@bitwarden/common/types/guid";
import { SendPolicyService } from "@bitwarden/send-ui";

import { HealthAccessService } from "../../../dirt/health/popup/services/health-access.service";

import { PremiumTrialProgressService } from "./premium-trial-progress.service";

/** The trial hub's features in the browser extension. */
export class BrowserPremiumTrialHubFeatures implements PremiumTrialHubFeatures {
  private readonly configService = inject(ConfigService);
  private readonly healthAccessService = inject(HealthAccessService);
  private readonly premiumTrialProgressService = inject(PremiumTrialProgressService);
  private readonly sendPolicyService = inject(SendPolicyService);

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
    // Health is only offered to users who can open it. Sharing an item by link is behind its own
    // flag: while it is off no item offers it, so the row could never be completed. Sharing by link
    // creates an item Send that opens without a password.
    return combineLatest([
      this.healthAccessService.healthEnabled$(userId),
      this.configService.getFeatureFlag$(FeatureFlag.PM34203TemporaryItemSharing),
      this.sendPolicyService.disableSend$,
      this.sendPolicyService.allowedSendTypes$,
      this.sendPolicyService.whoCanAccess$,
      this.premiumTrialProgressService.progress$(userId),
    ]).pipe(
      map(
        ([
          healthEnabled,
          sharingEnabled,
          disableSend,
          allowedSendTypes,
          whoCanAccess,
          progress,
        ]) => {
          const canShare =
            sharingEnabled &&
            !disableSend &&
            allowedSendTypes.includes(SendType.Item) &&
            whoCanAccess !== WhoCanAccessType.PasswordProtected;
          const canSendFiles = !disableSend && allowedSendTypes.includes(SendType.File);
          return [
            ...(healthEnabled ? [{ ...this.health, completed: progress.health }] : []),
            ...(canShare ? [{ ...this.shareViaLink, completed: progress.shareViaLink }] : []),
            ...(canSendFiles ? [{ ...this.sendFiles, completed: progress.sendFiles }] : []),
          ];
        },
      ),
    );
  }

  exploreMoreFeatures$(): Observable<PremiumTrialExploreFeature[]> {
    return of(this.exploreMore);
  }
}
