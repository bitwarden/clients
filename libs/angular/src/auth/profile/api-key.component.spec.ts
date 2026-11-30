import { ChangeDetectionStrategy, Component, forwardRef } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from "@angular/forms";
import { mock, MockProxy } from "jest-mock-extended";

// eslint-disable-next-line no-restricted-imports
import { UserVerificationFormInputComponent } from "@bitwarden/auth/angular";
import { UserVerificationService } from "@bitwarden/common/auth/abstractions/user-verification/user-verification.service.abstraction";
import { VerificationType } from "@bitwarden/common/auth/enums/verification-type";
import { SecretVerificationRequest } from "@bitwarden/common/auth/models/request/secret-verification.request";
import { ApiKeyResponse } from "@bitwarden/common/auth/models/response/api-key.response";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { DIALOG_DATA, DialogService } from "@bitwarden/components";

import { ApiKeyComponent, ApiKeyDialogData } from "./api-key.component";

@Component({
  selector: "app-user-verification-form-input",
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => StubUserVerificationFormInputComponent),
      multi: true,
    },
  ],
})
class StubUserVerificationFormInputComponent implements ControlValueAccessor {
  writeValue(): void {}
  registerOnChange(): void {}
  registerOnTouched(): void {}
}

describe("ApiKeyComponent", () => {
  let fixture: ComponentFixture<ApiKeyComponent>;
  let component: ApiKeyComponent;
  let userVerificationService: MockProxy<UserVerificationService>;
  let postKey: jest.Mock<Promise<ApiKeyResponse>, [string, SecretVerificationRequest]>;

  const data = (overrides: Partial<ApiKeyDialogData> = {}): ApiKeyDialogData => ({
    keyType: "user",
    entityId: "entity-id",
    postKey,
    scope: "api",
    grantType: "client_credentials",
    apiKeyTitle: "apiKey",
    apiKeyWarning: "userApiKeyWarning",
    apiKeyDescription: "userApiKeyDesc",
    ...overrides,
  });

  async function create(dialogData: ApiKeyDialogData) {
    await TestBed.configureTestingModule({
      imports: [ApiKeyComponent],
      providers: [
        { provide: DIALOG_DATA, useValue: dialogData },
        { provide: UserVerificationService, useValue: userVerificationService },
        { provide: I18nService, useValue: { t: (key: string) => key } },
      ],
    })
      .overrideComponent(ApiKeyComponent, {
        remove: { imports: [UserVerificationFormInputComponent] },
        add: { imports: [StubUserVerificationFormInputComponent] },
      })
      .compileComponents();

    fixture = TestBed.createComponent(ApiKeyComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  beforeEach(() => {
    userVerificationService = mock<UserVerificationService>();
    postKey = jest.fn();
  });

  it("requires verification before requesting the key", async () => {
    await create(data());

    await component.submit();

    expect(userVerificationService.buildRequest).not.toHaveBeenCalled();
    expect(postKey).not.toHaveBeenCalled();
    expect(component.clientSecret).toBeUndefined();
  });

  it("posts a verified request and shows the client credentials", async () => {
    await create(data());
    const request = new SecretVerificationRequest();
    userVerificationService.buildRequest.mockResolvedValue(request);
    postKey.mockResolvedValue({ apiKey: "secret" } as ApiKeyResponse);
    const verification = { type: VerificationType.MasterPassword, secret: "password" } as const;
    component.formGroup.setValue({ masterPassword: verification });

    await component.submit();

    expect(userVerificationService.buildRequest).toHaveBeenCalledWith(verification);
    expect(postKey).toHaveBeenCalledWith("entity-id", request);
    expect(component.clientSecret).toBe("secret");
    expect(component.clientId).toBe("user.entity-id");
  });

  it("does not show credentials when verification fails", async () => {
    await create(data({ isRotation: true }));
    userVerificationService.buildRequest.mockRejectedValue(new Error("invalid password"));
    component.formGroup.setValue({
      masterPassword: { type: VerificationType.MasterPassword, secret: "wrong" },
    });

    await expect(component.submit()).rejects.toThrow("invalid password");

    expect(postKey).not.toHaveBeenCalled();
    expect(component.clientSecret).toBeUndefined();
  });

  it("opens through the dialog service", () => {
    const dialogService = mock<DialogService>();
    const dialogData = data();

    ApiKeyComponent.open(dialogService, { data: dialogData });

    expect(dialogService.open).toHaveBeenCalledWith(ApiKeyComponent, { data: dialogData });
  });
});
