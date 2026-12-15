import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { FormBuilder } from "@angular/forms";
import { combineLatest, firstValueFrom } from "rxjs";
import { concatMap } from "rxjs/operators";

import { DomainSettingsService } from "@bitwarden/common/autofill/services/domain-settings.service";
import { MessagingService } from "@bitwarden/common/platform/abstractions/messaging.service";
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
  imports: [SettingsSwitchRowComponent],
})
export class VaultDisplaySettingsSectionComponent implements OnInit {
  protected readonly settings = VAULT_DISPLAY_SETTINGS;

  private readonly destroyRef = inject(DestroyRef);
  private readonly domainSettingsService = inject(DomainSettingsService);
  private readonly formBuilder = inject(FormBuilder);
  private readonly messagingService = inject(MessagingService);
  private readonly vaultCopyButtonsService = inject(VaultCopyButtonsService);

  protected readonly form = this.formBuilder.nonNullable.group({
    showFavicons: false,
    showQuickCopyActions: false,
  });

  async ngOnInit() {
    const values = await firstValueFrom(
      combineLatest({
        showFavicons: this.domainSettingsService.showFavicons$,
        showQuickCopyActions: this.vaultCopyButtonsService.showQuickCopyActions$,
      }),
    );
    this.form.setValue(values, { emitEvent: false });

    this.form.controls.showFavicons.valueChanges
      .pipe(
        concatMap((show) => this.saveFavicons(show)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();

    this.form.controls.showQuickCopyActions.valueChanges
      .pipe(
        concatMap((show) => this.saveQuickCopyActions(show)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();
  }

  private async saveFavicons(show: boolean) {
    await this.domainSettingsService.setShowFavicons(show);
    this.messagingService.send("refreshCiphers");
  }

  private async saveQuickCopyActions(show: boolean) {
    await this.vaultCopyButtonsService.setShowQuickCopyActions(show);
  }
}
