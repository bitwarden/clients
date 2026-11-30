import { ChangeDetectionStrategy, Component, inject, signal } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { FormControl, FormGroup, ReactiveFormsModule } from "@angular/forms";

import {
  WebauthnLoginAdminService,
  WebauthnLoginCredentialView,
} from "@bitwarden/angular/auth/webauthn-keys-rotation";
import { UserVerificationFormInputComponent } from "@bitwarden/auth/angular";
import { Verification } from "@bitwarden/common/auth/types/verification";
import { ErrorResponse } from "@bitwarden/common/models/response/error.response";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import {
  AsyncActionsModule,
  ButtonModule,
  CalloutModule,
  DIALOG_DATA,
  DialogModule,
  DialogRef,
  DialogService,
  ToastService,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

export type RemovePasskeyDialogData = Readonly<{
  credential: WebauthnLoginCredentialView;
}>;

/**
 * Removes a log-in-with-passkey credential after user verification. Desktop port of the web
 * DeleteCredentialDialogComponent over the shared WebauthnLoginAdminService.
 */
@Component({
  selector: "app-settings-webauthn-keys-rotation-remove-passkey-dialog",
  templateUrl: "remove-passkey-dialog.component.html",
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
export class RemovePasskeyDialogComponent {
  private readonly data = inject<RemovePasskeyDialogData>(DIALOG_DATA);
  private readonly dialogRef = inject(DialogRef);
  private readonly webauthnService = inject(WebauthnLoginAdminService);
  private readonly i18nService = inject(I18nService);
  private readonly logService = inject(LogService);
  private readonly toastService = inject(ToastService);

  protected readonly credential = this.data.credential;
  protected readonly loading = toSignal(this.webauthnService.loading$, { initialValue: false });
  protected readonly invalidSecret = signal(false);

  protected readonly form = new FormGroup({
    verification: new FormControl<Verification | null>(null),
  });

  protected readonly submit = async (): Promise<void> => {
    const verification = this.form.value.verification;
    if (verification == null) {
      return;
    }

    this.dialogRef.disableClose = true;
    try {
      await this.webauthnService.deleteCredential(this.credential.id, verification);
    } catch (error) {
      if (error instanceof ErrorResponse && error.statusCode === 400) {
        this.invalidSecret.set(true);
      } else {
        this.logService.error("Failed to remove passkey", error);
        this.toastService.showToast({
          variant: "error",
          title: this.i18nService.t("errorOccurred"),
          message: this.i18nService.t("unexpectedError"),
        });
      }
      return;
    } finally {
      this.dialogRef.disableClose = false;
    }

    this.toastService.showToast({
      variant: "success",
      message: this.i18nService.t("passkeyRemoved"),
    });
    await this.dialogRef.close(true);
  };

  static open(dialogService: DialogService, data: RemovePasskeyDialogData) {
    return dialogService.open<boolean, RemovePasskeyDialogData>(RemovePasskeyDialogComponent, {
      data,
    });
  }
}
