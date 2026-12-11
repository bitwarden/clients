import { DestroyRef, inject, Injectable } from "@angular/core";

import {
  PremiumUpgradeNudgeOptions,
  PremiumUpgradeNudgeService,
} from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { ToastService } from "@bitwarden/components";

@Injectable({ providedIn: "root" })
export class UpgradeNudgeOnEntryService {
  private readonly configService = inject(ConfigService);
  private readonly premiumUpgradeNudgeService = inject(PremiumUpgradeNudgeService);
  private readonly logService = inject(LogService);
  private readonly toastService = inject(ToastService);
  private readonly i18nService = inject(I18nService);

  async showUpgradeNudgeOnEntry(
    options: PremiumUpgradeNudgeOptions,
    onDismissed: () => Promise<void>,
    destroyRef: DestroyRef,
  ): Promise<void> {
    if (!(await this.upgradePathsEnabled()) || destroyRef.destroyed) {
      return;
    }
    try {
      await this.premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge(
        options,
        () => void this.leavePage(onDismissed, destroyRef),
      );
    } catch (error: unknown) {
      this.logService.error("Failed to show the upgrade nudge", error);
      this.toastService.showToast({
        variant: "error",
        message: this.i18nService.t("unexpectedError"),
      });
    }
  }

  private async upgradePathsEnabled(): Promise<boolean> {
    try {
      return await this.configService.getFeatureFlag(FeatureFlag.PM42214_FeatureBasedUpgradePaths);
    } catch (error: unknown) {
      this.logService.error("Failed to read the upgrade paths flag for the upgrade nudge", error);
      return false;
    }
  }

  private async leavePage(onDismissed: () => Promise<void>, destroyRef: DestroyRef): Promise<void> {
    if (destroyRef.destroyed) {
      return;
    }
    try {
      await onDismissed();
    } catch (error: unknown) {
      this.logService.error(
        "Failed to leave the page after the upgrade nudge was dismissed",
        error,
      );
    }
  }
}
