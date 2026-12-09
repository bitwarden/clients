import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";

import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { UserVerificationService } from "@bitwarden/common/auth/abstractions/user-verification/user-verification.service.abstraction";
import { VerificationType } from "@bitwarden/common/auth/enums/verification-type";
import { LogoutService } from "@bitwarden/common/auth/logout";
import { SecretVerificationRequest } from "@bitwarden/common/auth/models/request/secret-verification.request";
import { ErrorResponse } from "@bitwarden/common/models/response/error.response";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { DialogRef, ToastService } from "@bitwarden/components";

import { DeauthorizeSessionsDialogComponent } from "./deauthorize-sessions-dialog.component";

describe("DeauthorizeSessionsDialogComponent", () => {
  const userId = "user-id" as UserId;
  const verification = { type: VerificationType.MasterPassword, secret: "secret" } as const;

  let component: DeauthorizeSessionsDialogComponent;
  let apiService: MockProxy<ApiService>;
  let userVerificationService: MockProxy<UserVerificationService>;
  let logoutService: MockProxy<LogoutService>;
  let dialogRef: MockProxy<DialogRef>;
  let toastService: MockProxy<ToastService>;
  const request = new SecretVerificationRequest();

  beforeEach(async () => {
    apiService = mock<ApiService>();
    userVerificationService = mock<UserVerificationService>();
    userVerificationService.buildRequest.mockResolvedValue(request);
    logoutService = mock<LogoutService>();
    dialogRef = mock<DialogRef>();
    toastService = mock<ToastService>();

    await TestBed.configureTestingModule({
      imports: [DeauthorizeSessionsDialogComponent],
      providers: [
        { provide: ApiService, useValue: apiService },
        { provide: AccountService, useValue: mockAccountServiceWith(userId) },
        { provide: UserVerificationService, useValue: userVerificationService },
        { provide: LogoutService, useValue: logoutService },
        { provide: DialogRef, useValue: dialogRef },
        { provide: ToastService, useValue: toastService },
        { provide: I18nService, useValue: { t: (key: string) => key } },
      ],
    })
      .overrideComponent(DeauthorizeSessionsDialogComponent, {
        set: { template: "", imports: [] },
      })
      .compileComponents();

    component = TestBed.createComponent(DeauthorizeSessionsDialogComponent).componentInstance;
  });

  it("does nothing until the user has verified", async () => {
    await component["submit"]();

    expect(userVerificationService.buildRequest).not.toHaveBeenCalled();
    expect(apiService.postSecurityStamp).not.toHaveBeenCalled();
    expect(logoutService.logout).not.toHaveBeenCalled();
  });

  it("rotates the security stamp with the verified request and logs out this session", async () => {
    component["form"].setValue({ verification });

    await component["submit"]();

    expect(userVerificationService.buildRequest).toHaveBeenCalledWith(verification);
    expect(apiService.postSecurityStamp).toHaveBeenCalledWith(request);
    expect(dialogRef.close).toHaveBeenCalled();
    expect(toastService.showToast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "success", title: "sessionsDeauthorized" }),
    );
    expect(logoutService.logout).toHaveBeenCalledWith(userId, "deauthorizedSessions");
  });

  it("flags an invalid secret and does not log out when verification fails", async () => {
    component["form"].setValue({ verification });
    apiService.postSecurityStamp.mockRejectedValue(new ErrorResponse({}, 400));

    await expect(component["submit"]()).rejects.toBeInstanceOf(ErrorResponse);

    expect(component["invalidSecret"]()).toBe(true);
    expect(dialogRef.close).not.toHaveBeenCalled();
    expect(logoutService.logout).not.toHaveBeenCalled();
  });

  it("rethrows other errors without flagging the secret", async () => {
    component["form"].setValue({ verification });
    apiService.postSecurityStamp.mockRejectedValue(new Error("network"));

    await expect(component["submit"]()).rejects.toThrow("network");

    expect(component["invalidSecret"]()).toBe(false);
    expect(logoutService.logout).not.toHaveBeenCalled();
  });
});
