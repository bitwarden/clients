import { CommonModule } from "@angular/common";
import { AfterViewInit, Component } from "@angular/core";
import { FormBuilder, ReactiveFormsModule } from "@angular/forms";

import { JslibModule } from "@bitwarden/angular/jslib.module";
import {
  DialogRef,
  AsyncActionsModule,
  ButtonModule,
  DialogModule,
  FormFieldModule,
  IconButtonModule,
} from "@bitwarden/components";

// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  templateUrl: "sshkey-password-prompt.component.html",
  imports: [
    CommonModule,
    JslibModule,
    DialogModule,
    FormFieldModule,
    AsyncActionsModule,
    ButtonModule,
    IconButtonModule,
    ReactiveFormsModule,
  ],
})
export class SshKeyPasswordPromptComponent implements AfterViewInit {
  protected formGroup = this.formBuilder.group({
    sshKeyPassword: [""],
  });

  constructor(
    public dialogRef: DialogRef,
    protected formBuilder: FormBuilder,
  ) {}

  ngAfterViewInit() {
    // The `required` attribute makes the form field show its required marker, but it also attaches a
    // required validator that would show "Input is required." as soon as the field is blurred empty.
    // The error is only set on submit instead.
    this.formGroup.controls.sshKeyPassword.clearValidators();
    this.formGroup.controls.sshKeyPassword.updateValueAndValidity();
  }

  submit = () => {
    const control = this.formGroup.controls.sshKeyPassword;
    if (!control.value) {
      control.setErrors({ required: true });
      control.markAsTouched();
      return;
    }
    void this.dialogRef.close(this.formGroup.value.sshKeyPassword);
  };
}
