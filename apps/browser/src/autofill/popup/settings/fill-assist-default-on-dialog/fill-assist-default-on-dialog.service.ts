import { inject, Injectable } from "@angular/core";
import { Router } from "@angular/router";
import { firstValueFrom, Observable, switchMap, take } from "rxjs";

import { NudgesService, NudgeType } from "@bitwarden/angular/vault";
import { DomainSettingsService } from "@bitwarden/common/autofill/services/domain-settings.service";
import { UserId } from "@bitwarden/common/types/guid";
import { DialogService } from "@bitwarden/components";
import { CoachmarkService, VaultItemsTransferService } from "@bitwarden/vault";

import {
  FillAssistDefaultOnDialogComponent,
  FillAssistDefaultOnDialogResult,
} from "./fill-assist-default-on-dialog.component";

/**
 * Opens {@link FillAssistDefaultOnDialogComponent} when the default-on
 * notification should show and no higher-priority notice is pending.
 */
@Injectable()
export class FillAssistDefaultOnDialogService {
  private readonly domainSettingsService = inject(DomainSettingsService);
  private readonly vaultItemsTransferService = inject(VaultItemsTransferService);
  private readonly nudgesService = inject(NudgesService);
  private readonly coachmarkService = inject(CoachmarkService);
  private readonly dialogService = inject(DialogService);
  private readonly router = inject(Router);

  /**
   * Emits once per call, after the dialog closes or after a deferral.
   */
  conditionallyOpen$(userId: UserId): Observable<void> {
    return this.domainSettingsService.defaultOnNotificationShouldShow$.pipe(
      take(1),
      switchMap(async () => {
        if (await this.deferred(userId)) {
          return;
        }
        await this.openDialog();
      }),
    );
  }

  private async deferred(userId: UserId): Promise<boolean> {
    const transferInProgress = await firstValueFrom(
      this.vaultItemsTransferService.transferInProgress$,
    );
    if (transferInProgress) {
      return true;
    }

    const migrationInfo = await firstValueFrom(
      this.vaultItemsTransferService.userMigrationInfo$(userId),
    );
    if (migrationInfo.requiresMigration) {
      return true;
    }

    // Defer while a coachmark tour runs. The Explore path on the VFO1 new-
    // experience dialog dismisses the Vfo1NewExperience nudge before its
    // walkthrough tour starts, so the nudge check alone does not cover it.
    if (this.coachmarkService.isRunning()) {
      return true;
    }

    const vfo1Pending = await firstValueFrom(
      this.nudgesService.showNudgeSpotlight$(NudgeType.Vfo1NewExperience, userId),
    );
    if (vfo1Pending) {
      return true;
    }

    return false;
  }

  // Mark after close so closing the popup mid-view leaves the marker unset
  // and the dialog re-shows next open. Backdrop and escape count as
  // interaction. Go to Settings routes through /tabs/settings first so back
  // from /autofill goes to Settings, not Vault. Both hops go through the
  // router (not Location.go) so PopupRouterCacheService tracks them and
  // back behavior survives popup close and reopen.
  private async openDialog(): Promise<void> {
    const dialogRef = FillAssistDefaultOnDialogComponent.open(this.dialogService);
    const result = await firstValueFrom(dialogRef.closed);
    await this.domainSettingsService.markDefaultOnNotificationShown();
    if (result === FillAssistDefaultOnDialogResult.GoToSettings) {
      await this.router.navigateByUrl("/tabs/settings");
      await this.router.navigate(["/autofill"], { queryParams: { focus: "fill-assist" } });
    }
  }
}
