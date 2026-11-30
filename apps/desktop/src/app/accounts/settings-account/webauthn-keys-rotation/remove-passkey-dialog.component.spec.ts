import { ChangeDetectionStrategy, Component, forwardRef, input, model } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from "@angular/forms";
import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

import {
  WebauthnLoginAdminService,
  WebauthnLoginCredentialPrfStatus,
  WebauthnLoginCredentialView,
} from "@bitwarden/angular/auth/webauthn-keys-rotation";
import { UserVerificationFormInputComponent } from "@bitwarden/auth/angular";
import { VerificationType } from "@bitwarden/common/auth/enums/verification-type";
import { Verification } from "@bitwarden/common/auth/types/verification";
import { ErrorResponse } from "@bitwarden/common/models/response/error.response";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { DIALOG_DATA, DialogRef, DialogService, ToastService } from "@bitwarden/components";

import { RemovePasskeyDialogComponent } from "./remove-passkey-dialog.component";

@Component({
  selector: "app-user-verification-form-input",
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => FakeUserVerificationInputComponent),
      multi: true,
    },
  ],
})
class FakeUserVerificationInputComponent implements ControlValueAccessor {
  readonly invalidSecret = model(false);
  readonly name = input<string>();
  writeValue(): void {}
  registerOnChange(): void {}
  registerOnTouched(): void {}
}

function i18nService(): MockProxy<I18nService> {
  const service = mock<I18nService>();
  service.t.mockImplementation((key: string) => key);
  return service;
}

describe("RemovePasskeyDialogComponent", () => {
  let fixture: ComponentFixture<RemovePasskeyDialogComponent>;
  let component: RemovePasskeyDialogComponent;
  let webauthnService: MockProxy<WebauthnLoginAdminService>;
  let dialogRef: MockProxy<DialogRef>;
  let toastService: MockProxy<ToastService>;
  let logService: MockProxy<LogService>;

  const credential = new WebauthnLoginCredentialView(
    "cred-1",
    "YubiKey",
    WebauthnLoginCredentialPrfStatus.Enabled,
  );
  const verification: Verification = {
    type: VerificationType.MasterPassword,
    secret: "secret",
  };

  // `submit` is protected; tests drive it the same way the bitSubmit directive does.
  const submit = () => (component as unknown as { submit: () => Promise<void> }).submit();
  const form = () =>
    (
      component as unknown as {
        form: { controls: { verification: { setValue(v: Verification | null): void } } };
      }
    ).form;
  const invalidSecret = () =>
    (component as unknown as { invalidSecret: () => boolean }).invalidSecret();

  beforeEach(async () => {
    webauthnService = mock<WebauthnLoginAdminService>();
    Object.defineProperty(webauthnService, "loading$", { value: of(false) });
    dialogRef = mock<DialogRef>();
    toastService = mock<ToastService>();
    logService = mock<LogService>();

    await TestBed.configureTestingModule({
      imports: [RemovePasskeyDialogComponent],
      providers: [
        { provide: DIALOG_DATA, useValue: { credential } },
        { provide: DialogRef, useValue: dialogRef },
        { provide: WebauthnLoginAdminService, useValue: webauthnService },
        { provide: I18nService, useValue: i18nService() },
        { provide: LogService, useValue: logService },
        { provide: ToastService, useValue: toastService },
      ],
    })
      .overrideComponent(RemovePasskeyDialogComponent, {
        remove: { imports: [UserVerificationFormInputComponent] },
        add: { imports: [FakeUserVerificationInputComponent] },
      })
      .compileComponents();

    fixture = TestBed.createComponent(RemovePasskeyDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it("warns about losing passkey log in and asks for verification", () => {
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector("[data-testid='remove-passkey-warning']")?.textContent).toContain(
      "removePasskeyInfo",
    );
    expect(el.querySelector("app-user-verification-form-input")).not.toBeNull();
    expect(el.querySelector("#remove-passkey-dialog_button_remove")).not.toBeNull();
  });

  it("does nothing until the user has verified", async () => {
    await submit();

    expect(webauthnService.deleteCredential).not.toHaveBeenCalled();
    expect(dialogRef.close).not.toHaveBeenCalled();
  });

  it("removes the passkey with the verification and closes", async () => {
    form().controls.verification.setValue(verification);
    webauthnService.deleteCredential.mockResolvedValue();

    await submit();

    expect(webauthnService.deleteCredential).toHaveBeenCalledWith("cred-1", verification);
    expect(toastService.showToast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "success", message: "passkeyRemoved" }),
    );
    expect(dialogRef.close).toHaveBeenCalledWith(true);
  });

  it("flags a wrong secret and stays open", async () => {
    form().controls.verification.setValue(verification);
    webauthnService.deleteCredential.mockRejectedValue(
      new ErrorResponse({ message: "invalid" }, 400),
    );

    await submit();

    expect(invalidSecret()).toBe(true);
    expect(dialogRef.close).not.toHaveBeenCalled();
    expect(toastService.showToast).not.toHaveBeenCalled();
  });

  it("shows a generic error without echoing server details", async () => {
    form().controls.verification.setValue(verification);
    webauthnService.deleteCredential.mockRejectedValue(new Error("boom"));

    await submit();

    expect(toastService.showToast).toHaveBeenCalledWith({
      variant: "error",
      title: "errorOccurred",
      message: "unexpectedError",
    });
    expect(logService.error).toHaveBeenCalled();
    expect(dialogRef.close).not.toHaveBeenCalled();
  });

  it("opens with the credential as dialog data", () => {
    const dialogService = mock<DialogService>();

    RemovePasskeyDialogComponent.open(dialogService, { credential });

    expect(dialogService.open).toHaveBeenCalledWith(RemovePasskeyDialogComponent, {
      data: { credential },
    });
  });
});
