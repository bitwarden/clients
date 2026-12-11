import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { FormBuilder, ReactiveFormsModule } from "@angular/forms";
import { combineLatest, firstValueFrom } from "rxjs";

import { DomainSettingsService } from "@bitwarden/common/autofill/services/domain-settings.service";
import { MessagingService } from "@bitwarden/common/platform/abstractions/messaging.service";
import { FormFieldModule, SegmentedCardComponent, SwitchComponent } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";
import { VaultCopyButtonsService } from "@bitwarden/vault";

import { SettingsSwitchStateComponent } from "../shared/settings-switch-state.component";

/** The Vault display card: website icons and quick copy actions. */
@Component({
  selector: "app-vault-display-settings-section",
  templateUrl: "vault-display-settings-section.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormFieldModule,
    I18nPipe,
    ReactiveFormsModule,
    SegmentedCardComponent,
    SettingsSwitchStateComponent,
    SwitchComponent,
  ],
})
export class VaultDisplaySettingsSectionComponent implements OnInit {
  private readonly domainSettingsService = inject(DomainSettingsService);
  private readonly formBuilder = inject(FormBuilder);
  private readonly messagingService = inject(MessagingService);
  private readonly vaultCopyButtonsService = inject(VaultCopyButtonsService);

  protected readonly form = this.formBuilder.nonNullable.group({
    enableFavicons: false,
    showQuickCopyActions: false,
  });
  protected readonly formValue = signal(this.form.value);

  constructor() {
    this.form.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((value) => this.formValue.set(value));
  }

  async ngOnInit() {
    const values = await firstValueFrom(
      combineLatest({
        enableFavicons: this.domainSettingsService.showFavicons$,
        showQuickCopyActions: this.vaultCopyButtonsService.showQuickCopyActions$,
      }),
    );
    this.form.setValue(values, { emitEvent: false });
    this.formValue.set(this.form.value);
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
