import { ComponentFixture, TestBed } from "@angular/core/testing";
import { of } from "rxjs";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { SdkService } from "@bitwarden/common/platform/abstractions/sdk/sdk.service";
import { CipherType, FieldType } from "@bitwarden/common/vault/enums";
import { DIALOG_DATA } from "@bitwarden/components";
import { PasswordManagerClient, validate_uri_regex } from "@bitwarden/sdk-internal";

import {
  AddEditCustomFieldDialogComponent,
  AddEditCustomFieldDialogData,
} from "./add-edit-custom-field-dialog.component";

jest.mock("@bitwarden/sdk-internal", () => ({
  ...jest.requireActual("@bitwarden/sdk-internal"),
  isUriMatcherError: (error: unknown) => (error as Error)?.name === "UriMatcherError",
  validate_uri_regex: jest.fn(),
}));

const uriMatcherError = (variant: string) =>
  Object.assign(new Error("Pattern is not usable"), { name: "UriMatcherError", variant });

describe("AddEditCustomFieldDialogComponent", () => {
  const validateRegex = validate_uri_regex as jest.MockedFunction<typeof validate_uri_regex>;
  let component: AddEditCustomFieldDialogComponent;
  let fixture: ComponentFixture<AddEditCustomFieldDialogComponent>;
  const addField = jest.fn();
  const updateLabel = jest.fn();
  const removeField = jest.fn();

  const dialogData = {
    addField,
    updateLabel,
    removeField,
    cipherType: CipherType.Login,
  } as AddEditCustomFieldDialogData;

  beforeEach(async () => {
    addField.mockClear();
    updateLabel.mockClear();
    removeField.mockClear();
    validateRegex.mockReset();
    dialogData.editLabelConfig = undefined;

    await TestBed.configureTestingModule({
      imports: [AddEditCustomFieldDialogComponent],
      providers: [
        { provide: I18nService, useValue: { t: (key: string) => key } },
        { provide: DIALOG_DATA, useValue: dialogData },
        { provide: SdkService, useValue: { client$: of({} as PasswordManagerClient) } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(AddEditCustomFieldDialogComponent);
    component = fixture.componentInstance;
    // FIXME: Remove when updating file. Eslint update
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    fixture.detectChanges;
  });

  it("creates", () => {
    expect(component).toBeTruthy();
  });

  describe("regex labels", () => {
    beforeEach(() => {
      validateRegex.mockImplementation(() => {
        throw uriMatcherError("UnsupportedLookaround");
      });
    });

    it("rejects a new label whose `regex=` pattern can't be used", () => {
      component.customFieldForm.setValue({ type: FieldType.Text, label: "regex=(?<=a)b" });

      expect(component.customFieldForm.controls.label.errors).toEqual({
        invalidRegex: { message: "uriRegexLookahead" },
      });
      component.submit();
      expect(addField).not.toHaveBeenCalled();
    });

    it("validates the pattern of a property-prefixed label in its original case", () => {
      component.customFieldForm.setValue({ type: FieldType.Text, label: "ID=Regex=^User" });

      expect(validateRegex).toHaveBeenCalledWith("^User");
    });

    it("accepts labels without a `regex=` pattern", () => {
      component.customFieldForm.setValue({ type: FieldType.Text, label: "username" });

      expect(validateRegex).not.toHaveBeenCalled();
      expect(component.customFieldForm.valid).toBe(true);
    });

    it("warns about an unchanged saved label instead of blocking it", () => {
      dialogData.editLabelConfig = { index: 0, label: "regex=(?<=a)b" };
      component.customFieldForm.setValue({ type: FieldType.Text, label: "regex=(?<=a)b" });

      expect(component.customFieldForm.valid).toBe(true);
      expect(component["savedRegexWarning"]).toBe("uriRegexSavedLookahead");
    });
  });

  it("calls `addField` from DIALOG_DATA on with the type and label", () => {
    component.customFieldForm.setValue({ type: FieldType.Text, label: "Test Label" });

    component.submit();

    expect(addField).toHaveBeenCalledWith(FieldType.Text, "Test Label");
  });

  it("calls `updateLabel` from DIALOG_DATA with the new label", () => {
    component.variant = "edit";
    dialogData.editLabelConfig = { index: 0, label: "Test Label" };
    component.customFieldForm.setValue({ type: FieldType.Text, label: "Test Label 2" });

    component.submit();

    expect(updateLabel).toHaveBeenCalledWith(0, "Test Label 2");
  });

  it("calls `removeField` from DIALOG_DATA with the respective index", () => {
    dialogData.editLabelConfig = { index: 2, label: "Test Label" };

    component.removeField();

    expect(removeField).toHaveBeenCalledWith(2);
  });

  it.each([
    ["SecureNote", CipherType.SecureNote],
    ["SshKey", CipherType.SshKey],
    ["BankAccount", CipherType.BankAccount],
    ["DriversLicense", CipherType.DriversLicense],
    ["Passport", CipherType.Passport],
  ])('filters out "Linked" field type for %s cipher type', (_, cipherType) => {
    dialogData.cipherType = cipherType;

    fixture = TestBed.createComponent(AddEditCustomFieldDialogComponent);
    component = fixture.componentInstance;

    expect(component.fieldTypeOptions).not.toContainEqual(
      expect.objectContaining({ value: FieldType.Linked }),
    );
  });

  it("does not filter out 'Hidden' field type when 'disallowHiddenField' is false", () => {
    dialogData.disallowHiddenField = false;
    fixture = TestBed.createComponent(AddEditCustomFieldDialogComponent);
    component = fixture.componentInstance;

    expect(component.fieldTypeOptions).toContainEqual(
      expect.objectContaining({ value: FieldType.Hidden }),
    );
  });

  it("filers out 'Hidden' field type when 'disallowHiddenField' is true", () => {
    dialogData.disallowHiddenField = true;
    fixture = TestBed.createComponent(AddEditCustomFieldDialogComponent);
    component = fixture.componentInstance;

    expect(component.fieldTypeOptions).not.toContainEqual(
      expect.objectContaining({ value: FieldType.Hidden }),
    );
  });
});
