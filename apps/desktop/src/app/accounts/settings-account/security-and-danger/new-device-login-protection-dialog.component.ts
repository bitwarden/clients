import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { FormControl, FormGroup, ReactiveFormsModule } from "@angular/forms";
import { firstValueFrom } from "rxjs";

import { UserVerificationFormInputComponent } from "@bitwarden/auth/angular";
import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { AccountApiService } from "@bitwarden/common/auth/abstractions/account-api.service";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { UserVerificationService } from "@bitwarden/common/auth/abstractions/user-verification/user-verification.service.abstraction";
import { SetVerifyDevicesRequest } from "@bitwarden/common/auth/models/request/set-verify-devices.request";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { Verification } from "@bitwarden/common/auth/types/verification";
import { ErrorResponse } from "@bitwarden/common/models/response/error.response";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import {
  AsyncActionsModule,
  ButtonModule,
  CalloutModule,
  DialogModule,
  DialogRef,
  DialogService,
  ToastService,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { isVerificationFilled } from "../verification-filled";

/**
 * Turns new-device login protection (verification emails on login from a new device) on or off
 * after user verification. Desktop port of the web SetAccountVerifyDevicesDialogComponent.
 */
@Component({
  selector: "app-new-device-login-protection-dialog",
  templateUrl: "new-device-login-protection-dialog.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    AsyncActionsModule,
    ButtonModule,
    CalloutModule,
    DialogModule,
    TypographyModule,
    I18nPipe,
    UserVerificationFormInputComponent,
  ],
})
export class NewDeviceLoginProtectionDialogComponent implements OnInit {
  private readonly accountApiService = inject(AccountApiService);
  private readonly accountService = inject(AccountService);
  private readonly userVerificationService = inject(UserVerificationService);
  private readonly apiService = inject(ApiService);
  private readonly logService = inject(LogService);
  private readonly dialogRef = inject(DialogRef);
  private readonly toastService = inject(ToastService);
  private readonly i18nService = inject(I18nService);

  /** New-device verification defaults to on. */
  protected readonly verifyNewDeviceLogin = toSignal(
    this.accountService.accountVerifyNewDeviceLogin$,
    { initialValue: true },
  );
  protected readonly has2faConfigured = signal(false);
  protected readonly invalidSecret = signal(false);
  protected readonly isVerificationFilled = isVerificationFilled;

  protected readonly form = new FormGroup({
    verification: new FormControl<Verification | null>(null),
  });

  async ngOnInit(): Promise<void> {
    // GET /two-factor is restricted to the web client (403), and the shared ApiService signs the user
    // out on any authenticated 403, so read the flag from the profile instead.
    try {
      const profile = await this.apiService.getProfile();
      this.has2faConfigured.set(profile.twoFactorEnabled);
    } catch (e) {
      // Not knowing is not worth blocking the dialog; the warning stays visible.
      this.logService.error("Failed to load two-step login status", e);
    }
  }

  protected readonly submit = async (): Promise<void> => {
    const verification = this.form.value.verification;
    if (verification == null) {
      return;
    }

    try {
      const userId = await firstValueFrom(getUserId(this.accountService.activeAccount$));
      const request = await this.userVerificationService.buildRequest(
        verification,
        SetVerifyDevicesRequest,
      );
      request.verifyDevices = !this.verifyNewDeviceLogin();
      await this.accountApiService.setVerifyDevices(request);
      await this.accountService.setAccountVerifyNewDeviceLogin(userId, request.verifyDevices);
      await this.dialogRef.close();
      this.toastService.showToast({
        variant: "success",
        title: "",
        message: this.i18nService.t("accountNewDeviceLoginProtectionSaved"),
      });
    } catch (e) {
      if (e instanceof ErrorResponse && e.statusCode === 400) {
        this.invalidSecret.set(true);
      }
      throw e;
    }
  };

  static open(dialogService: DialogService) {
    return dialogService.open(NewDeviceLoginProtectionDialogComponent);
  }
}
