import { inject, Injectable } from "@angular/core";
import { Router } from "@angular/router";

import { PremiumUpgradeNudgeService } from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { ToastService } from "@bitwarden/components";
import { ARCHIVE_NUDGE_OPTIONS } from "@bitwarden/vault";

/**
 * Takes a user without Premium to the Archive page and shows the Premium upgrade nudge over it.
 * Shared by every extension entry point into Archive so the navigation lives in one place.
 */
@Injectable({ providedIn: "root" })
export class ArchiveUpgradeNudgeNavigationService {
  private readonly router = inject(Router);
  private readonly premiumUpgradeNudgeService = inject(PremiumUpgradeNudgeService);
  private readonly logService = inject(LogService);
  private readonly toastService = inject(ToastService);
  private readonly i18nService = inject(I18nService);

  /**
   * Opens the Archive page, then the upgrade nudge. Closing the nudge without starting an upgrade
   * returns the user to the vault list.
   *
   * @returns `true` when the user already has Premium, so no nudge was shown and the caller can
   * carry on with the archive action; otherwise `false`.
   */
  async openArchiveWithUpgradeNudge(): Promise<boolean> {
    try {
      if (!(await this.router.navigate(["/archive"]))) {
        return false;
      }
      return await this.premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge(
        ARCHIVE_NUDGE_OPTIONS,
        () => void this.returnToVault(),
      );
    } catch (error: unknown) {
      this.logService.error("Failed to show the archive upgrade nudge", error);
      this.toastService.showToast({
        variant: "error",
        message: this.i18nService.t("unexpectedError"),
      });
      return false;
    }
  }

  private async returnToVault(): Promise<void> {
    if (!this.router.url.startsWith("/archive")) {
      return;
    }
    try {
      await this.router.navigate(["/tabs/vault"]);
    } catch (error: unknown) {
      this.logService.error("Failed to return to the vault from the archive upgrade nudge", error);
    }
  }
}
