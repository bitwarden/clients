import { ChangeDetectionStrategy, Component, inject, signal } from "@angular/core";
import { FormControl, FormGroup, ReactiveFormsModule } from "@angular/forms";
import { firstValueFrom } from "rxjs";

import { UserVerificationFormInputComponent } from "@bitwarden/auth/angular";
import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { UserVerificationService } from "@bitwarden/common/auth/abstractions/user-verification/user-verification.service.abstraction";
import { LogoutService } from "@bitwarden/common/auth/logout";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { Verification } from "@bitwarden/common/auth/types/verification";
import { ErrorResponse } from "@bitwarden/common/models/response/error.response";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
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
 * Rotates the account security stamp after user verification, which signs the account out on
 * every device. Desktop port of the web DeauthorizeSessionsComponent.
 *
 * The current session is logged out explicitly with the `deauthorizedSessions` reason. Without
 * that, the next sync would fail on the rotated stamp and AppComponent would log out with
 * `invalidSecurityStamp`, showing a misleading "login expired" toast.
 */
@Component({
  selector: "app-deauthorize-sessions-dialog",
  templateUrl: "deauthorize-sessions-dialog.component.html",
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
export class DeauthorizeSessionsDialogComponent {
  private readonly apiService = inject(ApiService);
  private readonly accountService = inject(AccountService);
  private readonly userVerificationService = inject(UserVerificationService);
  private readonly logoutService = inject(LogoutService);
  private readonly dialogRef = inject(DialogRef);
  private readonly toastService = inject(ToastService);
  private readonly i18nService = inject(I18nService);

  protected readonly invalidSecret = signal(false);
  protected readonly isVerificationFilled = isVerificationFilled;

  protected readonly form = new FormGroup({
    verification: new FormControl<Verification | null>(null),
  });

  protected readonly submit = async (): Promise<void> => {
    const verification = this.form.value.verification;
    if (verification == null) {
      return;
    }

    try {
      const userId = await firstValueFrom(getUserId(this.accountService.activeAccount$));
      const request = await this.userVerificationService.buildRequest(verification);
      await this.apiService.postSecurityStamp(request);
      await this.dialogRef.close();
      this.toastService.showToast({
        variant: "success",
        title: this.i18nService.t("sessionsDeauthorized"),
        message: this.i18nService.t("logBackIn"),
      });
      await this.logoutService.logout(userId, "deauthorizedSessions");
    } catch (e) {
      if (e instanceof ErrorResponse && e.statusCode === 400) {
        this.invalidSecret.set(true);
      }
      throw e;
    }
  };

  static open(dialogService: DialogService) {
    return dialogService.open(DeauthorizeSessionsDialogComponent);
  }
}
