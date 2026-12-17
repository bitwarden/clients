import { ChangeDetectionStrategy, Component, inject } from "@angular/core";
import { FormBuilder, ReactiveFormsModule, Validators } from "@angular/forms";

import { ServiceAccountView, TrustPolicyService } from "@bitwarden/bit-sm";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import {
  AsyncActionsModule,
  ButtonModule,
  DIALOG_DATA,
  DialogModule,
  DialogRef,
  DialogService,
  FormFieldModule,
  InputModule,
  ToastService,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import {
  ISSUER_MAX_LENGTH,
  issuerUrlValidator,
  NAMESPACE_MAX_LENGTH,
  namespaceValidator,
  SERVICE_ACCOUNT_MAX_LENGTH,
  serviceAccountNameValidator,
} from "./trust-policy-validators";

export interface TrustPolicyDialogData {
  serviceAccountView: ServiceAccountView;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: "./trust-policy-dialog.component.html",
  imports: [
    ReactiveFormsModule,
    AsyncActionsModule,
    ButtonModule,
    DialogModule,
    FormFieldModule,
    InputModule,
    I18nPipe,
  ],
})
export class TrustPolicyDialogComponent {
  protected readonly data = inject<TrustPolicyDialogData>(DIALOG_DATA);
  private readonly dialogRef = inject(DialogRef);
  private readonly trustPolicyService = inject(TrustPolicyService);
  private readonly i18nService = inject(I18nService);
  private readonly toastService = inject(ToastService);

  protected readonly formGroup = inject(FormBuilder).nonNullable.group({
    name: ["", [Validators.required, Validators.maxLength(500)]],
    issuerUrl: [
      "",
      [
        Validators.required,
        Validators.maxLength(ISSUER_MAX_LENGTH),
        issuerUrlValidator(this.i18nService.t("trustPolicyIssuerUrlInvalid")),
      ],
    ],
    namespace: [
      "",
      [
        Validators.required,
        Validators.maxLength(NAMESPACE_MAX_LENGTH),
        namespaceValidator(this.i18nService.t("trustPolicyNameInvalid")),
      ],
    ],
    serviceAccount: [
      "",
      [
        Validators.required,
        Validators.maxLength(SERVICE_ACCOUNT_MAX_LENGTH),
        serviceAccountNameValidator(this.i18nService.t("trustPolicyNameInvalid")),
      ],
    ],
  });

  protected readonly submit = async () => {
    this.formGroup.markAllAsTouched();
    if (this.formGroup.invalid) {
      return;
    }

    const value = this.formGroup.getRawValue();
    await this.trustPolicyService.createKubernetesTrustPolicy(
      this.data.serviceAccountView.organizationId,
      this.data.serviceAccountView.id,
      {
        name: value.name.trim(),
        issuerUrl: value.issuerUrl,
        namespace: value.namespace,
        serviceAccount: value.serviceAccount,
      },
    );
    this.toastService.showToast({
      variant: "success",
      title: "",
      message: this.i18nService.t("trustPolicyCreated"),
    });
    await this.dialogRef.close();
  };

  static open(dialogService: DialogService, serviceAccountView: ServiceAccountView) {
    return dialogService.open<unknown, TrustPolicyDialogData>(TrustPolicyDialogComponent, {
      data: { serviceAccountView },
    });
  }
}
