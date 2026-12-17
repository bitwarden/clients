// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { Component, Inject, OnInit } from "@angular/core";
import { FormControl, FormGroup, Validators } from "@angular/forms";

import { AccessService, AccessTokenView, ServiceAccountView } from "@bitwarden/bit-sm";
import { DialogRef, DIALOG_DATA, DialogService, BitValidators } from "@bitwarden/components";

import { AccessTokenDetails, AccessTokenDialogComponent } from "./access-token-dialog.component";

export interface AccessTokenOperation {
  serviceAccountView: ServiceAccountView;
  kind?: "accessToken" | "decryptOnly";
}

// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  templateUrl: "./access-token-create-dialog.component.html",
  standalone: false,
})
export class AccessTokenCreateDialogComponent implements OnInit {
  protected formGroup = new FormGroup({
    name: new FormControl("", {
      validators: [Validators.required, Validators.maxLength(80), BitValidators.trimValidator],
      updateOn: "submit",
    }),
    expirationDateControl: new FormControl(null),
  });
  protected loading = false;

  expirationDayOptions = [7, 30, 60];

  constructor(
    public dialogRef: DialogRef,
    @Inject(DIALOG_DATA) public data: AccessTokenOperation,
    private dialogService: DialogService,
    private accessService: AccessService,
  ) {}

  async ngOnInit() {
    if (!this.data.serviceAccountView) {
      await this.dialogRef.close();
      throw new Error(
        `The access token create dialog was not called with the appropriate operation values.`,
      );
    }
  }

  submit = async () => {
    this.formGroup.markAllAsTouched();
    if (this.formGroup.invalid) {
      return;
    }

    const accessTokenView = new AccessTokenView();
    accessTokenView.name = this.formGroup.value.name;
    accessTokenView.expireAt = this.formGroup.value.expirationDateControl;
    const decryptOnly = this.data.kind === "decryptOnly";
    const accessToken = decryptOnly
      ? await this.accessService.createDecryptOnlyKey(
          this.data.serviceAccountView.organizationId,
          this.data.serviceAccountView.id,
          accessTokenView,
        )
      : await this.accessService.createAccessToken(
          this.data.serviceAccountView.organizationId,
          this.data.serviceAccountView.id,
          accessTokenView,
        );
    this.openAccessTokenDialog(
      this.data.serviceAccountView.name,
      accessToken,
      accessTokenView.expireAt,
      decryptOnly,
    );
    await this.dialogRef.close();
  };

  private openAccessTokenDialog(
    serviceAccountName: string,
    accessToken: string,
    expirationDate?: Date,
    decryptOnly = false,
  ) {
    this.dialogService.open<unknown, AccessTokenDetails>(AccessTokenDialogComponent, {
      data: {
        subTitle: serviceAccountName,
        expirationDate: expirationDate,
        accessToken: accessToken,
        decryptOnly,
      },
    });
  }

  static openNewAccessTokenDialog(
    dialogService: DialogService,
    serviceAccountView: ServiceAccountView,
    kind: "accessToken" | "decryptOnly" = "accessToken",
  ) {
    return dialogService.open<unknown, AccessTokenOperation>(AccessTokenCreateDialogComponent, {
      data: {
        serviceAccountView,
        kind,
      },
    });
  }
}
