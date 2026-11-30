import { ChangeDetectionStrategy, Component, inject } from "@angular/core";
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from "@angular/forms";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import {
  AsyncActionsModule,
  ButtonModule,
  DialogModule,
  DialogRef,
  DialogService,
  FileUploadComponent,
  FormFieldModule,
  ToastService,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { DesktopPremiumBillingService } from "../premium-billing.service";

import { PremiumBillingDialogResult } from "./cancel-premium-subscription-dialog.component";

export const PREMIUM_LICENSE_FILE_NAME = "bitwarden_premium_license.json";

/** Self-hosted only: uploads the Premium license file issued by the bitwarden.com account. */
@Component({
  selector: "app-premium-license-upload-dialog",
  templateUrl: "premium-license-upload-dialog.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AsyncActionsModule,
    ButtonModule,
    DialogModule,
    FileUploadComponent,
    FormFieldModule,
    I18nPipe,
    ReactiveFormsModule,
    TypographyModule,
  ],
})
export class PremiumLicenseUploadDialogComponent {
  private readonly billingService = inject(DesktopPremiumBillingService);
  private readonly dialogRef = inject<DialogRef<PremiumBillingDialogResult>>(DialogRef);
  private readonly i18nService = inject(I18nService);
  private readonly logService = inject(LogService);
  private readonly toastService = inject(ToastService);

  protected readonly Result = PremiumBillingDialogResult;
  protected readonly licenseFileName = PREMIUM_LICENSE_FILE_NAME;

  protected readonly formGroup = new FormGroup({
    file: new FormControl<File | null>(null, Validators.required),
  });

  protected readonly submit = async (): Promise<void> => {
    this.formGroup.markAllAsTouched();
    const file = this.formGroup.controls.file.value;
    if (file == null) {
      this.toastService.showToast({
        variant: "error",
        title: this.i18nService.t("errorOccurred"),
        message: this.i18nService.t("selectFile"),
      });
      return;
    }

    try {
      await this.billingService.uploadLicense(file);
    } catch (error: unknown) {
      this.logService.error("[PremiumLicenseUploadDialog] License upload failed", error);
      this.toastService.showToast({
        variant: "error",
        title: this.i18nService.t("errorOccurred"),
        message: this.i18nService.t("licenseUploadFailedVfo1"),
      });
      return;
    }

    this.toastService.showToast({
      variant: "success",
      title: "",
      message: this.i18nService.t("licenseUploadSuccess"),
    });
    await this.dialogRef.close(PremiumBillingDialogResult.Submitted);
  };

  static open(dialogService: DialogService) {
    return dialogService.open<PremiumBillingDialogResult>(PremiumLicenseUploadDialogComponent);
  }
}
