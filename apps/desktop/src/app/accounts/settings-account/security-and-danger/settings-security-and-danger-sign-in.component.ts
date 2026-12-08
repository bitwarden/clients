import { ChangeDetectionStrategy, Component, computed, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { catchError, defer, of, switchMap } from "rxjs";

import { UserDecryptionOptionsServiceAbstraction } from "@bitwarden/auth/common";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import {
  AsyncActionsModule,
  BadgeComponent,
  ButtonModule,
  DialogService,
  LinkModule,
  SegmentedCardComponent,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { DeviceManagementDialogComponent } from "../../../../auth/device-management/device-management-dialog.component";
import { ChangePasswordDialogComponent } from "../../../../auth/password-management/change-password-dialog.component";

import { FingerprintPhraseService } from "./fingerprint-phrase.service";
import { NewDeviceLoginProtectionDialogComponent } from "./new-device-login-protection-dialog.component";

/**
 * "Login and security" card on the account Security settings page: master password,
 * devices, fingerprint phrase and new-device login protection.
 */
@Component({
  selector: "app-settings-security-and-danger-sign-in",
  templateUrl: "settings-security-and-danger-sign-in.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AsyncActionsModule,
    BadgeComponent,
    ButtonModule,
    LinkModule,
    SegmentedCardComponent,
    TypographyModule,
    I18nPipe,
  ],
})
export class SettingsSecurityAndDangerSignInComponent {
  private readonly accountService = inject(AccountService);
  private readonly userDecryptionOptionsService = inject(UserDecryptionOptionsServiceAbstraction);
  private readonly configService = inject(ConfigService);
  private readonly dialogService = inject(DialogService);
  private readonly fingerprintPhraseService = inject(FingerprintPhraseService);

  protected readonly hasMasterPassword = toSignal(
    this.accountService.activeAccount$.pipe(
      switchMap((account) =>
        account == null
          ? of(false)
          : this.userDecryptionOptionsService.hasMasterPasswordById$(account.id),
      ),
    ),
    { initialValue: false },
  );

  // TODO: PM-34438 - remove flag check once desktop devices management is fully rolled out
  protected readonly devicesEnabled = toSignal(
    this.configService.getFeatureFlag$(FeatureFlag.PM34210_DesktopAddDevices),
    { initialValue: false },
  );

  /** New-device verification defaults to on. */
  protected readonly verifyNewDeviceLogin = toSignal(
    this.accountService.accountVerifyNewDeviceLogin$,
    { initialValue: true },
  );

  protected readonly fingerprintHelpUrl = "https://bitwarden.com/help/fingerprint-phrase/";

  protected readonly fingerprintPhrase = toSignal(
    defer(() => this.fingerprintPhraseService.get()).pipe(catchError(() => of(null))),
    { initialValue: null },
  );

  /** The fingerprint phrase row is always shown, so the card always has content. */
  readonly available = computed(() => true);

  protected readonly changePassword = (): void => {
    this.dialogService.open(ChangePasswordDialogComponent);
  };

  protected openDevices(): void {
    this.dialogService.open(DeviceManagementDialogComponent);
  }

  protected openNewDeviceLoginProtection(): void {
    NewDeviceLoginProtectionDialogComponent.open(this.dialogService);
  }
}
