import { ChangeDetectionStrategy, Component, OnInit, inject } from "@angular/core";
import { FormBuilder, ReactiveFormsModule } from "@angular/forms";
import { combineLatest, firstValueFrom } from "rxjs";

import { DomainSettingsService } from "@bitwarden/common/autofill/services/domain-settings.service";
import { MessagingService } from "@bitwarden/common/platform/abstractions/messaging.service";
import { SegmentedCardComponent } from "@bitwarden/components";
import { VaultCopyButtonsService } from "@bitwarden/vault";

import { SettingDeclaration } from "../definitions/setting-definition";
import { SettingsSwitchRowComponent } from "../shared/settings-switch-row.component";

export const VAULT_DISPLAY_SETTINGS = {
  showFavicons: {
    id: "showFavicons",
    labelKey: "showIconsChangePasswordUrls",
    descriptionKey: "showIconsChangePasswordUrlsDesc",
  },
  showQuickCopyActions: {
    id: "showQuickCopyActions",
    labelKey: "showQuickCopyActionsInVault",
    descriptionKey: "showQuickCopyActionsInVaultDesc",
  },
} satisfies Record<string, SettingDeclaration>;

/** The Vault display card: website icons and quick copy actions. */
@Component({
  selector: "app-vault-display-settings-section",
  templateUrl: "vault-display-settings-section.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, SegmentedCardComponent, SettingsSwitchRowComponent],
})
export class VaultDisplaySettingsSectionComponent implements OnInit {
  protected readonly settings = VAULT_DISPLAY_SETTINGS;

  private readonly domainSettingsService = inject(DomainSettingsService);
  private readonly formBuilder = inject(FormBuilder);
  private readonly messagingService = inject(MessagingService);
  private readonly vaultCopyButtonsService = inject(VaultCopyButtonsService);

  protected readonly form = this.formBuilder.nonNullable.group({
    enableFavicons: false,
    showQuickCopyActions: false,
  });

  async ngOnInit() {
    const values = await firstValueFrom(
      combineLatest({
        enableFavicons: this.domainSettingsService.showFavicons$,
        showQuickCopyActions: this.vaultCopyButtonsService.showQuickCopyActions$,
      }),
    );
    this.form.setValue(values, { emitEvent: false });
  }

  protected async saveFavicons() {
    await this.domainSettingsService.setShowFavicons(this.form.controls.enableFavicons.value);
    this.messagingService.send("refreshCiphers");
  }

  protected async saveQuickCopyActions() {
    await this.vaultCopyButtonsService.setShowQuickCopyActions(
      this.form.controls.showQuickCopyActions.value,
    );
  }
}
