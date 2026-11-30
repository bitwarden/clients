import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from "@angular/core";
import { firstValueFrom } from "rxjs";

import { EmergencyAccessService } from "@bitwarden/angular/auth/emergency-access";
import { IconComponent } from "@bitwarden/angular/vault/components/icon.component";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { EmergencyAccessId } from "@bitwarden/common/types/guid";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import {
  ButtonModule,
  CalloutModule,
  DIALOG_DATA,
  DialogModule,
  DialogService,
  IconModule,
  ItemModule,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";
import { EmergencyViewDialogComponent } from "@bitwarden/vault";

export type SettingsEmergencyAccessVaultDialogData = Readonly<{
  emergencyAccessId: EmergencyAccessId;
  grantorName: string;
}>;

/**
 * Read-only list of a grantor's vault items for an approved "View" emergency access. Desktop
 * counterpart of the web vault's emergency access view page; each item opens the shared
 * emergency view dialog.
 */
@Component({
  selector: "app-settings-emergency-access-vault-dialog",
  templateUrl: "settings-emergency-access-vault-dialog.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ButtonModule,
    CalloutModule,
    DialogModule,
    I18nPipe,
    IconComponent,
    IconModule,
    ItemModule,
    TypographyModule,
  ],
})
export class SettingsEmergencyAccessVaultDialogComponent implements OnInit {
  protected readonly data = inject<SettingsEmergencyAccessVaultDialogData>(DIALOG_DATA);
  private readonly emergencyAccessService = inject(EmergencyAccessService);
  private readonly accountService = inject(AccountService);
  private readonly dialogService = inject(DialogService);
  private readonly logService = inject(LogService);

  protected readonly loading = signal(true);
  protected readonly loadFailed = signal(false);
  protected readonly ciphers = signal<CipherView[]>([]);

  async ngOnInit() {
    try {
      const userId = await firstValueFrom(getUserId(this.accountService.activeAccount$));
      this.ciphers.set(
        await this.emergencyAccessService.getViewOnlyCiphers(this.data.emergencyAccessId, userId),
      );
    } catch (e) {
      this.logService.error(e);
      this.loadFailed.set(true);
    } finally {
      this.loading.set(false);
    }
  }

  protected selectCipher(cipher: CipherView) {
    EmergencyViewDialogComponent.open(this.dialogService, {
      cipher,
      emergencyAccessId: this.data.emergencyAccessId,
    });
  }

  static open(dialogService: DialogService, data: SettingsEmergencyAccessVaultDialogData) {
    return dialogService.open<void, SettingsEmergencyAccessVaultDialogData>(
      SettingsEmergencyAccessVaultDialogComponent,
      { data },
    );
  }
}
