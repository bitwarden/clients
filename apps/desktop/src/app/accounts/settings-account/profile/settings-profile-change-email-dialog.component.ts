import { ChangeDetectionStrategy, Component, inject } from "@angular/core";

import { ChangeEmailComponent } from "@bitwarden/angular/auth/profile";
import { DialogModule, DialogRef, DialogService } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { SETTINGS_WEB_CLIENT_ONLY_API } from "../web-client-only-api";

/**
 * Hosts the shared change-email form (master password, then an emailed code) in a dialog.
 * ChangeEmailService comes from the shared jslib services module.
 */
@Component({
  selector: "app-settings-profile-change-email-dialog",
  templateUrl: "settings-profile-change-email-dialog.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DialogModule, I18nPipe, ChangeEmailComponent],
})
export class SettingsProfileChangeEmailDialogComponent {
  private readonly dialogRef = inject(DialogRef);

  /**
   * `GET /two-factor` is web-client-only and a 403 signs the user out, so the shared form must not
   * look up the email two-step login warning while that holds.
   */
  protected readonly webClientOnly = inject(SETTINGS_WEB_CLIENT_ONLY_API);

  protected async close(): Promise<void> {
    await this.dialogRef.close();
  }

  static open(dialogService: DialogService) {
    return dialogService.open(SettingsProfileChangeEmailDialogComponent);
  }
}
