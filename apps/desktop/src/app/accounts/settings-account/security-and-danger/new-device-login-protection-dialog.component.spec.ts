import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { AccountApiService } from "@bitwarden/common/auth/abstractions/account-api.service";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { UserVerificationService } from "@bitwarden/common/auth/abstractions/user-verification/user-verification.service.abstraction";
import { VerificationType } from "@bitwarden/common/auth/enums/verification-type";
import { SetVerifyDevicesRequest } from "@bitwarden/common/auth/models/request/set-verify-devices.request";
import { ErrorResponse } from "@bitwarden/common/models/response/error.response";
import { ProfileResponse } from "@bitwarden/common/models/response/profile.response";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { FakeAccountService, mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { DialogRef, ToastService } from "@bitwarden/components";

import { NewDeviceLoginProtectionDialogComponent } from "./new-device-login-protection-dialog.component";

describe("NewDeviceLoginProtectionDialogComponent", () => {
  const userId = "user-id" as UserId;
  const verification = { type: VerificationType.MasterPassword, secret: "secret" } as const;

  let component: NewDeviceLoginProtectionDialogComponent;
  let accountService: FakeAccountService;
  let accountApiService: MockProxy<AccountApiService>;
  let userVerificationService: MockProxy<UserVerificationService>;
  let apiService: MockProxy<ApiService>;
  let logService: MockProxy<LogService>;
  let dialogRef: MockProxy<DialogRef>;
  let toastService: MockProxy<ToastService>;

  async function setup(verifyDevices: boolean, twoFactorEnabled: boolean, profileFails = false) {
    accountService = mockAccountServiceWith(userId);
    accountService.accountVerifyNewDeviceLogin$ = of(verifyDevices);
    jest.spyOn(accountService, "setAccountVerifyNewDeviceLogin");

    accountApiService = mock<AccountApiService>();
    userVerificationService = mock<UserVerificationService>();
    userVerificationService.buildRequest.mockImplementation(
      async () => new SetVerifyDevicesRequest() as any,
    );
    apiService = mock<ApiService>();
    if (profileFails) {
      apiService.getProfile.mockRejectedValue(new Error("offline"));
    } else {
      apiService.getProfile.mockResolvedValue({ twoFactorEnabled } as ProfileResponse);
    }
    logService = mock<LogService>();
    dialogRef = mock<DialogRef>();
    toastService = mock<ToastService>();

    await TestBed.configureTestingModule({
      imports: [NewDeviceLoginProtectionDialogComponent],
      providers: [
        { provide: AccountService, useValue: accountService },
        { provide: AccountApiService, useValue: accountApiService },
        { provide: UserVerificationService, useValue: userVerificationService },
        { provide: ApiService, useValue: apiService },
        { provide: LogService, useValue: logService },
        { provide: DialogRef, useValue: dialogRef },
        { provide: ToastService, useValue: toastService },
        { provide: I18nService, useValue: { t: (key: string) => key } },
      ],
    })
      .overrideComponent(NewDeviceLoginProtectionDialogComponent, {
        set: { template: "", imports: [] },
      })
      .compileComponents();

    const fixture = TestBed.createComponent(NewDeviceLoginProtectionDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
  }

  it("records whether two-step login is configured", async () => {
    await setup(true, false);
    expect(component["has2faConfigured"]()).toBe(false);

    TestBed.resetTestingModule();
    await setup(true, true);
    expect(component["has2faConfigured"]()).toBe(true);
  });

  it("reads two-step login status from the profile, never from the web-only /two-factor endpoint", async () => {
    await setup(true, true);

    expect(apiService.getProfile).toHaveBeenCalledTimes(1);
  });

  it("keeps the warning and stays usable when the profile cannot be loaded", async () => {
    await setup(true, true, true);

    expect(component["has2faConfigured"]()).toBe(false);
    expect(logService.error).toHaveBeenCalled();
  });

  it("does nothing until the user has verified", async () => {
    await setup(true, false);

    await component["submit"]();

    expect(accountApiService.setVerifyDevices).not.toHaveBeenCalled();
  });

  it("turns protection off when it is currently on", async () => {
    await setup(true, true);
    component["form"].setValue({ verification });

    await component["submit"]();

    expect(userVerificationService.buildRequest).toHaveBeenCalledWith(
      verification,
      SetVerifyDevicesRequest,
    );
    expect(accountApiService.setVerifyDevices).toHaveBeenCalledWith(
      expect.objectContaining({ verifyDevices: false }),
    );
    expect(accountService.setAccountVerifyNewDeviceLogin).toHaveBeenCalledWith(userId, false);
    expect(dialogRef.close).toHaveBeenCalled();
    expect(toastService.showToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: "accountNewDeviceLoginProtectionSaved" }),
    );
  });

  it("turns protection on when it is currently off", async () => {
    await setup(false, true);
    component["form"].setValue({ verification });

    await component["submit"]();

    expect(accountApiService.setVerifyDevices).toHaveBeenCalledWith(
      expect.objectContaining({ verifyDevices: true }),
    );
    expect(accountService.setAccountVerifyNewDeviceLogin).toHaveBeenCalledWith(userId, true);
  });

  it("flags an invalid secret and keeps local state when verification fails", async () => {
    await setup(true, true);
    component["form"].setValue({ verification });
    accountApiService.setVerifyDevices.mockRejectedValue(new ErrorResponse({}, 400));

    await expect(component["submit"]()).rejects.toBeInstanceOf(ErrorResponse);

    expect(component["invalidSecret"]()).toBe(true);
    expect(accountService.setAccountVerifyNewDeviceLogin).not.toHaveBeenCalled();
    expect(dialogRef.close).not.toHaveBeenCalled();
  });
});
