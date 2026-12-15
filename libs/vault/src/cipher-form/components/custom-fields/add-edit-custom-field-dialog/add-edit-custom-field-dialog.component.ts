// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { CommonModule } from "@angular/common";
import { Component, Inject, inject } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from "@angular/forms";
import { catchError, EMPTY, map, take } from "rxjs";

import { JslibModule } from "@bitwarden/angular/jslib.module";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { SdkService } from "@bitwarden/common/platform/abstractions/sdk/sdk.service";
import { CipherType, FieldType } from "@bitwarden/common/vault/enums";
import { SdkBoundedRegexMatcher } from "@bitwarden/common/vault/utils/bounded-regex-matcher";
import { fieldNameRegexPattern } from "@bitwarden/common/vault/utils/field-name-regex";
import {
  DIALOG_DATA,
  AsyncActionsModule,
  ButtonModule,
  DialogModule,
  FormFieldModule,
  IconButtonModule,
  LinkModule,
  PopoverModule,
  SelectModule,
} from "@bitwarden/components";

import { regexErrorMessageKey, savedRegexWarningKey } from "../../regex-validation-messages";

export type AddEditCustomFieldDialogData = {
  addField: (type: FieldType, label: string) => void;
  updateLabel: (index: number, label: string) => void;
  removeField: (index: number) => void;
  /** Type of cipher */
  cipherType: CipherType;
  /** When provided, dialog will display edit label variants */
  editLabelConfig?: { index: number; label: string };
  disallowHiddenField?: boolean;
};

// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  selector: "vault-add-edit-custom-field-dialog",
  templateUrl: "./add-edit-custom-field-dialog.component.html",
  imports: [
    CommonModule,
    JslibModule,
    DialogModule,
    ButtonModule,
    FormFieldModule,
    SelectModule,
    ReactiveFormsModule,
    IconButtonModule,
    AsyncActionsModule,
    LinkModule,
    PopoverModule,
  ],
})
export class AddEditCustomFieldDialogComponent {
  variant: "add" | "edit";

  private regexMatcher?: SdkBoundedRegexMatcher;

  /** Why the saved label's `regex=` pattern won't match; a warning so the label stays saveable. */
  protected savedRegexWarning: string | null = null;

  customFieldForm = this.formBuilder.group({
    type: FieldType.Text,
    label: [
      "",
      [
        Validators.required,
        (control: AbstractControl<string>) => this.validateLabelRegex(control.value),
      ],
    ],
  });

  fieldTypeOptions = [
    { name: this.i18nService.t("cfTypeText"), value: FieldType.Text },
    { name: this.i18nService.t("cfTypeHidden"), value: FieldType.Hidden },
    { name: this.i18nService.t("cfTypeCheckbox"), value: FieldType.Boolean },
    { name: this.i18nService.t("cfTypeLinked"), value: FieldType.Linked },
  ];

  FieldType = FieldType;

  constructor(
    @Inject(DIALOG_DATA) private data: AddEditCustomFieldDialogData,
    private formBuilder: FormBuilder,
    private i18nService: I18nService,
  ) {
    this.variant = data.editLabelConfig ? "edit" : "add";

    inject(SdkService)
      .client$.pipe(
        take(1),
        map(() => new SdkBoundedRegexMatcher()),
        // Without the SDK, validation is skipped and `regex=` labels don't match at autofill time.
        catchError(() => EMPTY),
        takeUntilDestroyed(),
      )
      .subscribe((matcher) => {
        this.regexMatcher = matcher;
        this.customFieldForm.controls.label.updateValueAndValidity();
      });

    this.fieldTypeOptions = this.fieldTypeOptions.filter((option) => {
      if (this.data.disallowHiddenField && option.value === FieldType.Hidden) {
        return false;
      }
      const omitLinkedFieldTypeForCiphers: number[] = [
        CipherType.SecureNote,
        CipherType.SshKey,
        CipherType.BankAccount,
        CipherType.DriversLicense,
        CipherType.Passport,
      ];
      if (omitLinkedFieldTypeForCiphers.includes(this.data.cipherType)) {
        return option.value !== FieldType.Linked;
      }

      return true;
    });

    if (this.variant === "edit") {
      this.customFieldForm.controls.label.setValue(data.editLabelConfig.label);
      this.customFieldForm.controls.type.disable();
    }
  }

  /** Rejects new or edited `regex=` labels the SDK won't evaluate, so they can't be saved. */
  private validateLabelRegex(label: string | null): ValidationErrors | null {
    this.savedRegexWarning = null;
    const pattern = label ? fieldNameRegexPattern(label) : undefined;
    if (pattern === undefined || !this.regexMatcher) {
      return null;
    }

    const error = this.regexMatcher.validate(pattern);
    if (error == null) {
      return null;
    }

    // Blocking an unchanged saved label would stop users deleting or retyping the field.
    if (label === this.data?.editLabelConfig?.label) {
      this.savedRegexWarning = this.i18nService.t(savedRegexWarningKey(error));
      return null;
    }
    return { invalidRegex: { message: this.i18nService.t(regexErrorMessageKey(error)) } };
  }

  getTypeHint(): string {
    switch (this.customFieldForm.get("type")?.value) {
      case FieldType.Text:
        return this.i18nService.t("textHelpText");
      case FieldType.Hidden:
        return this.i18nService.t("hiddenHelpText");
      case FieldType.Boolean:
        return this.i18nService.t("checkBoxHelpText");
      case FieldType.Linked:
        return this.i18nService.t("linkedHelpText");
      default:
        return "";
    }
  }

  /** Direct the form submission to the proper action */
  submit = () => {
    if (this.variant === "add") {
      this.addField();
    } else {
      this.updateLabel();
    }
  };

  /** Invoke the `addField` callback with the custom field details */
  addField() {
    if (this.customFieldForm.invalid) {
      return;
    }

    const { type, label } = this.customFieldForm.value;
    this.data.addField(type, label);
  }

  /** Invoke the `updateLabel` callback with the new label */
  updateLabel() {
    if (this.customFieldForm.invalid) {
      return;
    }

    const { label } = this.customFieldForm.value;
    this.data.updateLabel(this.data.editLabelConfig.index, label);
  }

  /** Invoke the `removeField` callback */
  removeField() {
    this.data.removeField(this.data.editLabelConfig.index);
  }
}
