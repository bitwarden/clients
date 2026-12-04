import { inject, Injectable } from "@angular/core";
import { Router } from "@angular/router";

import { PremiumUpgradeNudgeService } from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { ToastService } from "@bitwarden/components";
import { ARCHIVE_NUDGE_OPTIONS } from "@bitwarden/vault";

/**
 * Opens the Archive page and shows the Premium upgrade nudge over it. Shared by the extension's
 * Premium-gated entry points into Archive so the navigate-then-nudge sequence lives in one place.
 * Callers should already know the user cannot archive.
 */
@Injectable({ providedIn: "root" })
export class ArchiveUpgradeNudgeNavigationService {
  private readonly router = inject(Router);
  private readonly premiumUpgradeNudgeService = inject(PremiumUpgradeNudgeService);
  private readonly logService = inject(LogService);
  private readonly toastService = inject(ToastService);
  private readonly i18nService = inject(I18nService);

  /**
   * Opens the Archive page, then the upgrade nudge. If the nudge closes for any reason other than
   * a started upgrade, or fails to open, the user is sent to the vault list, provided they are
   * still on the Archive page.
   *
   * @returns `true` if the user turned out to have Premium: no nudge was shown and they are left
   * on the Archive page. `false` if the nudge was opened, the navigation did not end on the
   * Archive page, or an error occurred (logged and shown as a toast). Resolves when the nudge
   * opens, not when it closes.
   */
  async openArchiveWithUpgradeNudge(): Promise<boolean> {
    try {
      // A guard can redirect the navigation and still resolve it `true`, so check where it ended.
      if (!(await this.router.navigate(["/archive"])) || !this.onArchivePage()) {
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
      await this.returnToVault();
      return false;
    }
  }

  private async returnToVault(): Promise<void> {
    // The nudge can close after the user has already left the Archive page; only move them if
    // they are still on it.
    if (!this.onArchivePage()) {
      return;
    }
    try {
      await this.router.navigate(["/tabs/vault"]);
    } catch (error: unknown) {
      this.logService.error("Failed to return to the vault from the archive upgrade nudge", error);
    }
  }

  private onArchivePage(): boolean {
    return this.router.url.startsWith("/archive");
  }
}
