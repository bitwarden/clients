import { inject, Injectable } from "@angular/core";
import { firstValueFrom } from "rxjs";

import { ClientType } from "@bitwarden/client-type";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import {
  PremiumCheckoutPending,
  PremiumCheckoutPendingService,
} from "@bitwarden/common/billing/abstractions/account/premium-checkout-pending.service";
import { BillingApiServiceAbstraction } from "@bitwarden/common/billing/abstractions/billing-api.service.abstraction";
import {
  PremiumUpgradeNudgeOptions,
  PremiumUpgradeNudgeService,
} from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";
import { PremiumCheckoutSessionPlatform } from "@bitwarden/common/billing/models/request/premium-checkout-session.request";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { SyncService } from "@bitwarden/common/platform/sync";
import { UserId } from "@bitwarden/common/types/guid";
import { DialogService, ToastService } from "@bitwarden/components";

import { PremiumUpgradeNudgeComponent } from "../components/premium-upgrade-nudge/premium-upgrade-nudge.component";

@Injectable()
export class ExternalCheckoutPremiumUpgradeNudgeService implements PremiumUpgradeNudgeService {
  private readonly accountService = inject(AccountService);
  private readonly billingAccountProfileStateService = inject(BillingAccountProfileStateService);
  private readonly dialogService = inject(DialogService);
  private readonly platformUtilsService = inject(PlatformUtilsService);
  private readonly environmentService = inject(EnvironmentService);
  private readonly configService = inject(ConfigService);
  private readonly billingApiService = inject(BillingApiServiceAbstraction);
  private readonly premiumCheckoutPendingService = inject(PremiumCheckoutPendingService);
  private readonly toastService = inject(ToastService);
  private readonly i18nService = inject(I18nService);
  private readonly logService = inject(LogService);
  private readonly syncService = inject(SyncService);

  async hasPremiumOrShowUpgradeNudge(
    options: PremiumUpgradeNudgeOptions,
    onDismissed?: () => void,
  ): Promise<boolean> {
    const userId = await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId));
    // Read before Premium: a checkout return syncs Premium before it clears this record.
    const pending = await this.premiumCheckoutPendingService.getCheckoutPending(userId);
    if (pending?.acknowledged) {
      // The user may have paid and missed the Premium push, so check before offering an upgrade.
      await this.syncService.fullSync(false);
    }
    const hasPremium = await firstValueFrom(
      this.billingAccountProfileStateService.hasPremiumFromAnySource$(userId),
    );
    if (hasPremium) {
      return true;
    }
    if (pending?.featureNameKey != null && !pending.acknowledged) {
      return false;
    }

    let checkoutStarted = false;
    const dialogRef = PremiumUpgradeNudgeComponent.open(this.dialogService, {
      data: {
        options,
        upgrade: async () => {
          checkoutStarted = await this.launchCheckout(userId, {
            featureNameKey: options.checkoutFeatureNameKey,
          });
        },
      },
      disableClose:
        this.platformUtilsService.getClientType() === ClientType.Browser &&
        !options.closeOnBackdropClick,
    });
    if (onDismissed != null) {
      void firstValueFrom(dialogRef.closed).then(() => {
        if (!checkoutStarted) {
          onDismissed();
        }
      });
    }
    return false;
  }

  async openPremiumCheckout(checkoutFeatureNameKey?: string): Promise<void> {
    const userId = await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId));
    await this.launchCheckout(userId, { featureNameKey: checkoutFeatureNameKey });
  }

  private async launchCheckout(userId: UserId, context: PremiumCheckoutPending): Promise<boolean> {
    try {
      const environment = await firstValueFrom(this.environmentService.environment$);
      const checkoutFlagEnabled = await this.configService.getFeatureFlag(
        FeatureFlag.PM34515_BrowserDesktopCheckout,
      );
      const bypassSelfHostCheck = await this.configService.getFeatureFlag(
        FeatureFlag.DebugDisableSelfHostPremiumCheck,
      );
      const platform = this.resolveCheckoutPlatform();

      if (
        checkoutFlagEnabled &&
        (environment.isCloud() || bypassSelfHostCheck) &&
        platform != null
      ) {
        const { checkoutSessionUrl } = await this.billingApiService.createPremiumCheckoutSession({
          platform,
        });
        this.platformUtilsService.launchUri(checkoutSessionUrl);

        try {
          await this.premiumCheckoutPendingService.markCheckoutLaunched(userId, context);
        } catch (error: unknown) {
          this.logService.error("Failed to mark premium checkout as pending", error);
        }
      } else {
        this.platformUtilsService.launchUri(
          environment.getWebVaultUrl() +
            "/#/settings/subscription/premium?callToAction=upgradeToPremium",
        );
      }
      return true;
    } catch (error: unknown) {
      this.toastService.showToast({
        variant: "error",
        title: this.i18nService.t("error"),
        message: this.i18nService.t("unexpectedError"),
      });
      this.logService.error("Failed to start premium upgrade", error);
      return false;
    }
  }

  private resolveCheckoutPlatform(): PremiumCheckoutSessionPlatform | null {
    switch (this.platformUtilsService.getClientType()) {
      case ClientType.Browser:
        return "browser";
      case ClientType.Desktop:
        return "desktop";
      default:
        return null;
    }
  }
}
