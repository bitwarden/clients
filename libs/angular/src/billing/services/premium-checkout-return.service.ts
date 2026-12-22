import { inject, Injectable, NgZone } from "@angular/core";
import { filter, finalize, firstValueFrom, take, takeUntil } from "rxjs";

import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { PremiumCheckoutPendingService } from "@bitwarden/common/billing/abstractions/account/premium-checkout-pending.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { SyncService } from "@bitwarden/common/platform/sync";
import { UserId } from "@bitwarden/common/types/guid";
import { DialogService, ToastService } from "@bitwarden/components";

import { PremiumCheckoutProcessingComponent } from "../components/premium-checkout-processing/premium-checkout-processing.component";

@Injectable()
export class PremiumCheckoutReturnService {
  private readonly billingAccountProfileStateService = inject(BillingAccountProfileStateService);
  private readonly dialogService = inject(DialogService);
  private readonly i18nService = inject(I18nService);
  private readonly logService = inject(LogService);
  private readonly ngZone = inject(NgZone);
  private readonly premiumCheckoutPendingService = inject(PremiumCheckoutPendingService);
  private readonly syncService = inject(SyncService);
  private readonly toastService = inject(ToastService);

  private reconciling = false;
  private rechecking = false;
  private processingSurfaceOpen = false;

  /**
   * Call whenever the user may be back from checkout, such as when the app opens or regains focus.
   * Does nothing while an earlier return is being reconciled or its processing surface is open.
   */
  async handleReturn(userId: UserId): Promise<void> {
    if (this.reconciling || this.processingSurfaceOpen) {
      return;
    }
    this.reconciling = true;
    try {
      await this.reconcile(userId);
    } finally {
      this.reconciling = false;
    }
  }

  private async reconcile(userId: UserId): Promise<void> {
    const pending = await this.premiumCheckoutPendingService.getCheckoutPending(userId);
    if (pending == null) {
      return;
    }

    if (pending.acknowledged) {
      // Not awaited: this runs on every return until Premium arrives, and the browser popup waits
      // for handleReturn before it finishes starting up.
      void this.recheckAcknowledged(userId);
      return;
    }

    // Sync even if Premium is already reflected; desktop only refreshes its app menu after a sync.
    await this.syncService.fullSync(true);

    const featureNameKey = pending.featureNameKey;
    if (featureNameKey == null) {
      await this.premiumCheckoutPendingService.clearCheckoutPending(userId);
      return;
    }
    if (await this.hasPremium(userId)) {
      await this.premiumCheckoutPendingService.clearCheckoutPending(userId);
      this.showUpgradedToast();
      return;
    }
    this.openProcessingSurface(userId, featureNameKey);
  }

  /** Looks for Premium that arrived after the user closed the processing surface. */
  private async recheckAcknowledged(userId: UserId): Promise<void> {
    if (this.rechecking) {
      return;
    }
    this.rechecking = true;
    try {
      // Not forced: granting Premium bumps the account revision date, so this only runs a full
      // sync when something has changed.
      await this.syncService.fullSync(false);
      if (await this.hasPremium(userId)) {
        await this.premiumCheckoutPendingService.clearCheckoutPending(userId);
        this.showUpgradedToast();
      }
    } catch (e) {
      this.logService.error("Failed to recheck the acknowledged premium checkout", e);
    } finally {
      this.rechecking = false;
    }
  }

  private openProcessingSurface(userId: UserId, featureNameKey: string): void {
    const dialogRef = PremiumCheckoutProcessingComponent.open(this.dialogService, {
      featureNameKey,
    });
    this.processingSurfaceOpen = true;
    // Updated on close, not before: the record keeps upgrade nudges closed while the surface is open.
    dialogRef.closed.pipe(finalize(() => void this.finishReturn(userId))).subscribe();
    this.billingAccountProfileStateService
      .hasPremiumFromAnySource$(userId)
      .pipe(
        filter((hasPremium) => hasPremium),
        take(1),
        takeUntil(dialogRef.closed),
      )
      .subscribe(() =>
        // State updates in the browser extension can arrive outside the Angular zone.
        this.ngZone.run(() => {
          this.showUpgradedToast();
          void dialogRef.close();
        }),
      );
  }

  private async finishReturn(userId: UserId): Promise<void> {
    try {
      if (await this.hasPremium(userId)) {
        await this.premiumCheckoutPendingService.clearCheckoutPending(userId);
      } else {
        // Kept, so that later returns still pick up Premium if its push notification is missed.
        await this.premiumCheckoutPendingService.acknowledgeCheckoutPending(userId);
      }
    } catch (e) {
      this.logService.error("Failed to update the pending premium checkout", e);
    } finally {
      this.processingSurfaceOpen = false;
    }
  }

  private hasPremium(userId: UserId): Promise<boolean> {
    return firstValueFrom(this.billingAccountProfileStateService.hasPremiumFromAnySource$(userId));
  }

  private showUpgradedToast(): void {
    this.toastService.showToast({
      variant: "success",
      message: this.i18nService.t("upgradedToPremium"),
    });
  }
}
