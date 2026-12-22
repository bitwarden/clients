import { ChangeDetectionStrategy, Component, inject } from "@angular/core";
import { FormBuilder, ReactiveFormsModule, Validators } from "@angular/forms";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import {
  ProviderApiServiceAbstraction,
  UpdateProviderOrganizationRequest,
} from "@bitwarden/common/provider";
import {
  AsyncActionsModule,
  ButtonModule,
  DIALOG_DATA,
  DialogConfig,
  DialogModule,
  DialogRef,
  DialogService,
  FormFieldModule,
  ToastService,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

type ManageClientNameDialogParams = {
  providerId: string;
  organization: {
    id: string;
    name: string;
    seats: number;
  };
};

export const ManageClientNameDialogResultType = Object.freeze({
  Closed: "closed",
  Submitted: "submitted",
} as const);
export type ManageClientNameDialogResultType =
  (typeof ManageClientNameDialogResultType)[keyof typeof ManageClientNameDialogResultType];

export const openManageClientNameDialog = (
  dialogService: DialogService,
  dialogConfig: DialogConfig<ManageClientNameDialogParams>,
) =>
  dialogService.open<ManageClientNameDialogResultType, ManageClientNameDialogParams>(
    ManageClientNameDialogComponent,
    dialogConfig,
  );

@Component({
  templateUrl: "manage-client-name-dialog.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    I18nPipe,
    DialogModule,
    FormFieldModule,
    ButtonModule,
    AsyncActionsModule,
  ],
})
export class ManageClientNameDialogComponent {
  private readonly providerApiService = inject(ProviderApiServiceAbstraction);
  private readonly dialogRef = inject<DialogRef<ManageClientNameDialogResultType>>(DialogRef);
  private readonly formBuilder = inject(FormBuilder);
  private readonly i18nService = inject(I18nService);
  private readonly toastService = inject(ToastService);
  protected readonly dialogParams = inject<ManageClientNameDialogParams>(DIALOG_DATA);

  protected readonly ResultType = ManageClientNameDialogResultType;
  protected readonly formGroup = this.formBuilder.group({
    name: [this.dialogParams.organization.name, Validators.required],
  });

  protected readonly submit = async (): Promise<void> => {
    this.formGroup.markAllAsTouched();

    if (this.formGroup.invalid) {
      return;
    }

    const name = this.formGroup.value.name;
    if (name == null) {
      return;
    }
    const request = new UpdateProviderOrganizationRequest({
      assignedSeats: this.dialogParams.organization.seats,
      name,
    });

    await this.providerApiService.updateProviderOrganization(
      this.dialogParams.providerId,
      this.dialogParams.organization.id,
      request,
    );

    this.toastService.showToast({
      variant: "success",
      message: this.i18nService.t("updatedOrganizationName"),
    });

    await this.dialogRef.close(ManageClientNameDialogResultType.Submitted);
  };
}
