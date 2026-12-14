import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

// This import has been flagged as unallowed for this class. It may be involved in a circular dependency loop.
// eslint-disable-next-line no-restricted-imports
import { AuthRequestServiceAbstraction } from "@bitwarden/auth/common";
import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { DevicesServiceAbstraction } from "@bitwarden/common/auth/abstractions/devices/devices.service.abstraction";
import { AuthRequestResponse } from "@bitwarden/common/auth/models/response/auth-request.response";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { ValidationService } from "@bitwarden/common/platform/abstractions/validation.service";
import { mockAccountInfoWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { DialogRef, DIALOG_DATA, ToastService } from "@bitwarden/components";
import { LogService } from "@bitwarden/logging";
import { AuthRequestFingerprint } from "@bitwarden/sdk-internal";

import { LoginApprovalDialogComponent } from "./login-approval-dialog.component";

describe("LoginApprovalDialogComponent", () => {
  let component: LoginApprovalDialogComponent;
  let fixture: ComponentFixture<LoginApprovalDialogComponent>;

  let accountService: MockProxy<AccountService>;
  let apiService: MockProxy<ApiService>;
  let authRequestService: MockProxy<AuthRequestServiceAbstraction>;
  let devicesService: MockProxy<DevicesServiceAbstraction>;
  let dialogRef: MockProxy<DialogRef>;
  let i18nService: MockProxy<I18nService>;
  let logService: MockProxy<LogService>;
  let toastService: MockProxy<ToastService>;
  let validationService: MockProxy<ValidationService>;

  const testNotificationId = "test-notification-id";
  const testEmail = "test@bitwarden.com";
  const testPublicKey = "test-public-key";
  const testFingerprint = {
    authRequestId: "test-notification-id",
    fingerprintText: "test-phrase",
  } as unknown as AuthRequestFingerprint;

  beforeEach(async () => {
    accountService = mock<AccountService>();
    apiService = mock<ApiService>();
    authRequestService = mock<AuthRequestServiceAbstraction>();
    devicesService = mock<DevicesServiceAbstraction>();
    dialogRef = mock<DialogRef>();
    i18nService = mock<I18nService>();
    logService = mock<LogService>();
    toastService = mock<ToastService>();
    validationService = mock<ValidationService>();

    accountService.activeAccount$ = of({
      id: "test-user-id" as UserId,
      ...mockAccountInfoWith({
        email: testEmail,
        name: null,
      }),
    });

    await TestBed.configureTestingModule({
      imports: [LoginApprovalDialogComponent],
      providers: [
        { provide: DIALOG_DATA, useValue: { notificationId: testNotificationId } },
        { provide: AccountService, useValue: accountService },
        { provide: ApiService, useValue: apiService },
        { provide: AuthRequestServiceAbstraction, useValue: authRequestService },
        { provide: DevicesServiceAbstraction, useValue: devicesService },
        { provide: DialogRef, useValue: dialogRef },
        { provide: I18nService, useValue: i18nService },
        { provide: LogService, useValue: logService },
        { provide: ToastService, useValue: toastService },
        { provide: ValidationService, useValue: validationService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(LoginApprovalDialogComponent);
    component = fixture.componentInstance;
  });

  it("creates successfully", () => {
    expect(component).toBeTruthy();
  });

  describe("ngOnInit", () => {
    beforeEach(() => {
      apiService.getAuthRequest.mockResolvedValue({
        publicKey: testPublicKey,
        creationDate: new Date().toISOString(),
      } as AuthRequestResponse);
      authRequestService.getFingerprint.mockResolvedValue(testFingerprint);
    });

    it("retrieves and sets auth request data", async () => {
      await component.ngOnInit();

      expect(apiService.getAuthRequest).toHaveBeenCalledWith(testNotificationId);
      expect(component.email).toBe(testEmail);
      expect(authRequestService.getFingerprint).toHaveBeenCalledWith(testNotificationId);
      expect(component.fingerprint).toEqual(testFingerprint);
    });

    it("updates time text initially", async () => {
      i18nService.t.mockReturnValue("justNow");

      await component.ngOnInit();
      expect(component.requestTimeText).toBe("justNow");
    });
  });

  describe("retrieveAuthRequestAndRespond", () => {
    const verifiedAuthRequestResponse = {
      id: "test-request-id",
      publicKey: testPublicKey,
      creationDate: new Date().toISOString(),
      requestApproved: undefined,
      responseDate: undefined,
    } as AuthRequestResponse;

    const refetchedAuthRequestResponse = {
      ...verifiedAuthRequestResponse,
      publicKey: "refetched-public-key",
    } as AuthRequestResponse;

    beforeEach(async () => {
      // Fetch #1 (fingerprint-verified) happens in ngOnInit.
      apiService.getAuthRequest.mockResolvedValueOnce(verifiedAuthRequestResponse);
      authRequestService.getFingerprint.mockResolvedValue(testFingerprint);
      await component.ngOnInit();

      // Fetch #2 (validity check inside retrieveAuthRequestAndRespond)
      apiService.getAuthRequest.mockResolvedValueOnce(refetchedAuthRequestResponse);
    });

    it("denyLogin answers the original request, not the re-fetched one", async () => {
      authRequestService.approveOrDenyAuthRequest.mockResolvedValue(verifiedAuthRequestResponse);
      i18nService.t.mockReturnValue("denied message");

      await component.denyLogin();

      expect(authRequestService.approveOrDenyAuthRequest).toHaveBeenCalledWith(
        false,
        verifiedAuthRequestResponse,
        testFingerprint,
      );
      expect(authRequestService.approveOrDenyAuthRequest).not.toHaveBeenCalledWith(
        false,
        expect.objectContaining({ publicKey: "refetched-public-key" }),
      );
      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "info",
        message: "denied message",
      });
    });

    it("approveLogin passes the fingerprint the user confirmed", async () => {
      authRequestService.approveOrDenyAuthRequest.mockResolvedValue(verifiedAuthRequestResponse);

      await component.approveLogin();

      expect(authRequestService.approveOrDenyAuthRequest).toHaveBeenCalledWith(
        true,
        verifiedAuthRequestResponse,
        testFingerprint,
      );
      expect(authRequestService.approveOrDenyAuthRequest).not.toHaveBeenCalledWith(
        true,
        expect.objectContaining({ publicKey: "refetched-public-key" }),
      );
    });

    it("shows info toast and does not answer when the re-fetched request is already answered", async () => {
      apiService.getAuthRequest.mockReset();
      apiService.getAuthRequest.mockResolvedValueOnce(verifiedAuthRequestResponse);
      authRequestService.getFingerprint.mockResolvedValue(testFingerprint);
      await component.ngOnInit();
      apiService.getAuthRequest.mockResolvedValueOnce({
        ...refetchedAuthRequestResponse,
        requestApproved: true,
      } as AuthRequestResponse);
      i18nService.t.mockReturnValue("no longer valid");

      await component.denyLogin();

      expect(authRequestService.approveOrDenyAuthRequest).not.toHaveBeenCalled();
      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "info",
        message: "no longer valid",
      });
    });

    it("logs an error and does not fetch or answer if authRequestResponse was never populated", async () => {
      component.authRequestResponse = undefined;
      apiService.getAuthRequest.mockReset();

      await component.denyLogin();

      expect(apiService.getAuthRequest).not.toHaveBeenCalled();
      expect(authRequestService.approveOrDenyAuthRequest).not.toHaveBeenCalled();
      expect(logService.error).toHaveBeenCalled();
    });
  });
});
