import { ChangeDetectionStrategy, Component, computed, inject, signal } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { of } from "rxjs";
import { switchMap } from "rxjs/operators";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { SyncService } from "@bitwarden/common/platform/sync";
import { ButtonModule, SegmentedCardComponent } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { SettingDeclaration } from "../definitions/setting-definition";
import { SettingsRowComponent } from "../shared/settings-row.component";

export const SYNC_SETTINGS = {
  syncVault: { id: "syncVault", labelKey: "syncVaultHeading", keywords: ["syncNow"] },
} satisfies Record<string, SettingDeclaration>;

/** The Sync card: when the vault last synced, and a button to sync now. */
@Component({
  selector: "app-sync-settings-section",
  templateUrl: "sync-settings-section.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SegmentedCardComponent, ButtonModule, I18nPipe, SettingsRowComponent],
})
export class SyncSettingsSectionComponent {
  protected readonly settings = SYNC_SETTINGS;

  private readonly accountService = inject(AccountService);
  private readonly i18nService = inject(I18nService);
  private readonly platformUtilsService = inject(PlatformUtilsService);
  private readonly syncService = inject(SyncService);

  protected readonly syncing = signal(false);
  private readonly lastSync = toSignal(
    this.accountService.activeAccount$.pipe(
      switchMap((account) => (account == null ? of(null) : this.syncService.lastSync$(account.id))),
    ),
    { initialValue: null },
  );
  protected readonly lastSyncText = computed(() => {
    const last = this.lastSync();
    return last
      ? new Intl.DateTimeFormat(this.i18nService.translationLocale, {
          dateStyle: "medium",
          timeStyle: "short",
        }).format(last)
      : this.i18nService.t("never");
  });

  protected async syncNow() {
    this.syncing.set(true);
    try {
      await this.syncService.fullSync(true, true);
      this.platformUtilsService.showToast("success", "", this.i18nService.t("syncingComplete"));
    } catch {
      this.platformUtilsService.showToast("error", "", this.i18nService.t("syncingFailed"));
    } finally {
      this.syncing.set(false);
    }
  }
}
