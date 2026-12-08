import { ChangeDetectionStrategy, Component, inject, signal } from "@angular/core";
import { FormControl, FormGroup, ReactiveFormsModule } from "@angular/forms";

import { UserVerificationFormInputComponent } from "@bitwarden/auth/angular";
import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { UserVerificationService } from "@bitwarden/common/auth/abstractions/user-verification/user-verification.service.abstraction";
import { Verification } from "@bitwarden/common/auth/types/verification";
import { ErrorResponse } from "@bitwarden/common/models/response/error.response";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { SyncService } from "@bitwarden/common/platform/sync";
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
 * Permanently deletes every item and folder in the individual vault after user verification.
 * Desktop port of the individual-vault path of the web PurgeVaultComponent (organization purge
 * stays in the web Admin Console).
 */
@Component({
  selector: "app-purge-vault-dialog",
  templateUrl: "purge-vault-dialog.component.html",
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
export class PurgeVaultDialogComponent {
  private readonly apiService = inject(ApiService);
  private readonly userVerificationService = inject(UserVerificationService);
  private readonly syncService = inject(SyncService);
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
      const request = await this.userVerificationService.buildRequest(verification);
      await this.apiService.postPurgeCiphers(request);
    } catch (e) {
      if (e instanceof ErrorResponse && e.statusCode === 400) {
        this.invalidSecret.set(true);
      }
      throw e;
    }

    this.toastService.showToast({
      variant: "success",
      title: "",
      message: this.i18nService.t("vaultPurged"),
    });
    await this.syncService.fullSync(true);
    await this.dialogRef.close();
  };

  static open(dialogService: DialogService) {
    return dialogService.open(PurgeVaultDialogComponent);
  }
}
