import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

import { OrganizationUserApiService } from "@bitwarden/admin-console/common";
import { UserVerificationDialogComponent } from "@bitwarden/auth/angular";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { VerificationType } from "@bitwarden/common/auth/enums/verification-type";
import { VerificationWithSecret } from "@bitwarden/common/auth/types/verification";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { OrganizationId } from "@bitwarden/common/types/guid";
import { SyncService } from "@bitwarden/common/vault/abstractions/sync/sync.service.abstraction";
import { DialogService, ToastService } from "@bitwarden/components";
import { AccountRecoveryTrustComponent } from "@bitwarden/key-management-ui";
import { Fingerprint, Uuid } from "@bitwarden/sdk-internal";

import { MemberActionsService } from "../member-actions/member-actions.service";

import { AccountRecoveryEnrollmentService } from "./account-recovery-enrollment.service";

jest.mock("@bitwarden/auth/angular", () => ({
  UserVerificationDialogComponent: {
    open: jest.fn(),
  },
}));

jest.mock("@bitwarden/key-management-ui", () => ({
  AccountRecoveryTrustComponent: {
    open: jest.fn(),
  },
}));

const organizationId = "22222222-2222-2222-2222-222222222222" as OrganizationId;
const FINGERPRINT: Fingerprint = {
  entityId: organizationId as unknown as Uuid,
  entityType: "organization",
  fingerprintText: "sticky-kettle-mural-dashing-oblong",
};

describe("AccountRecoveryEnrollmentService", () => {
  let service: AccountRecoveryEnrollmentService;
  let dialogService: MockProxy<DialogService>;
  let organizationUserApiService: MockProxy<OrganizationUserApiService>;
  let i18nService: MockProxy<I18nService>;
  let syncService: MockProxy<SyncService>;
  let logService: MockProxy<LogService>;
  let toastService: MockProxy<ToastService>;
  let configService: MockProxy<ConfigService>;
  let memberActionsService: MockProxy<MemberActionsService>;

  const organization = {
    id: organizationId,
    name: "Test Org",
    userId: "33333333-3333-3333-3333-333333333333",
  } as unknown as Organization;

  /** Runs the flow and returns the `verificationFn` the user verification dialog was given. */
  const runWith = async (secret: VerificationWithSecret) => {
    await service.enroll(organization);

    const options = (UserVerificationDialogComponent.open as jest.Mock).mock.calls[0][1];
    return await options.verificationType.verificationFn(secret);
  };

  beforeEach(() => {
    jest.clearAllMocks();

    dialogService = mock<DialogService>();
    organizationUserApiService = mock<OrganizationUserApiService>();
    i18nService = mock<I18nService>();
    syncService = mock<SyncService>();
    logService = mock<LogService>();
    toastService = mock<ToastService>();
    configService = mock<ConfigService>();
    memberActionsService = mock<MemberActionsService>();

    memberActionsService.getAccountRecoveryFingerprint.mockResolvedValue(FINGERPRINT);
    memberActionsService.enrollInAccountRecovery.mockResolvedValue({ success: true });

    // The member confirms the fingerprint by default.
    (AccountRecoveryTrustComponent.open as jest.Mock).mockReturnValue({ closed: of(true) });

    // The verification dialog reports success; each test drives `verificationFn` itself.
    (UserVerificationDialogComponent.open as jest.Mock).mockResolvedValue({
      userAction: "confirm",
      verificationSuccess: true,
    });

    TestBed.configureTestingModule({
      providers: [
        AccountRecoveryEnrollmentService,
        { provide: DialogService, useValue: dialogService },
        { provide: OrganizationUserApiService, useValue: organizationUserApiService },
        { provide: I18nService, useValue: i18nService },
        { provide: SyncService, useValue: syncService },
        { provide: LogService, useValue: logService },
        { provide: ToastService, useValue: toastService },
        { provide: ConfigService, useValue: configService },
        { provide: MemberActionsService, useValue: memberActionsService },
      ],
    });

    service = TestBed.inject(AccountRecoveryEnrollmentService);
  });

  describe("enroll", () => {
    it("shows the fingerprint the SDK derived", async () => {
      await runWith({ type: VerificationType.MasterPassword, secret: "pw" });

      expect(memberActionsService.getAccountRecoveryFingerprint).toHaveBeenCalledWith(
        organizationId,
      );
      const data = (AccountRecoveryTrustComponent.open as jest.Mock).mock.calls[0][1];
      expect(data.fingerprint).toBe(FINGERPRINT);
    });

    it("enrolls through the SDK with the confirmed fingerprint and the master password", async () => {
      await runWith({ type: VerificationType.MasterPassword, secret: "pw" });

      expect(memberActionsService.enrollInAccountRecovery).toHaveBeenCalledWith(
        organizationId,
        { masterPassword: "pw" },
        FINGERPRINT,
      );
    });

    it("sends a one-time code as the otp verification", async () => {
      await runWith({ type: VerificationType.OTP, secret: "123456" });

      expect(memberActionsService.enrollInAccountRecovery).toHaveBeenCalledWith(
        organizationId,
        { otp: "123456" },
        FINGERPRINT,
      );
    });

    it("does not post the enrollment directly", async () => {
      await runWith({ type: VerificationType.MasterPassword, secret: "pw" });

      expect(
        organizationUserApiService.putOrganizationUserResetPasswordEnrollment,
      ).not.toHaveBeenCalled();
    });

    it("aborts without enrolling when the member does not trust the fingerprint", async () => {
      (AccountRecoveryTrustComponent.open as jest.Mock).mockReturnValue({ closed: of(false) });

      await expect(
        runWith({ type: VerificationType.MasterPassword, secret: "pw" }),
      ).rejects.toThrow("Organization not trusted");
      expect(memberActionsService.enrollInAccountRecovery).not.toHaveBeenCalled();
    });

    it("surfaces a failed enrollment as a verification failure", async () => {
      memberActionsService.enrollInAccountRecovery.mockResolvedValue({
        success: false,
        error: "Server said no",
      });

      await expect(
        runWith({ type: VerificationType.MasterPassword, secret: "pw" }),
      ).rejects.toThrow("Server said no");
    });

    it("shows why enrollment failed, rather than leaving it as a generic verification error", async () => {
      memberActionsService.enrollInAccountRecovery.mockResolvedValue({
        success: false,
        error: "Fingerprint mismatch",
      });
      i18nService.t.mockReturnValue("An error has occurred.");

      await expect(
        runWith({ type: VerificationType.MasterPassword, secret: "pw" }),
      ).rejects.toThrow("Fingerprint mismatch");
      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "error",
        title: "An error has occurred.",
        message: "Fingerprint mismatch",
      });
    });

    it("rejects a PIN, which the server cannot verify for enrollment", async () => {
      await expect(runWith({ type: VerificationType.PIN, secret: "1234" })).rejects.toThrow(
        "Unsupported verification type",
      );
      expect(memberActionsService.enrollInAccountRecovery).not.toHaveBeenCalled();
    });
  });

  describe("after a successful enrollment", () => {
    it("shows the success toast and syncs", async () => {
      i18nService.t.mockReturnValue("Enrolled");

      await service.enroll(organization);

      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "success",
        message: "Enrolled",
      });
      expect(syncService.fullSync).toHaveBeenCalledWith(true);
    });

    it("does not sync when the member cancelled", async () => {
      (UserVerificationDialogComponent.open as jest.Mock).mockResolvedValue({
        userAction: "cancel",
        verificationSuccess: false,
      });

      await service.enroll(organization);

      expect(syncService.fullSync).not.toHaveBeenCalled();
    });
  });
  describe("withdraw", () => {
    it("posts the legacy request when the flag is off", async () => {
      configService.getFeatureFlag.mockResolvedValue(false);

      await service.withdraw(organization);

      expect(
        organizationUserApiService.putOrganizationUserResetPasswordEnrollment,
      ).toHaveBeenCalledWith(
        organizationId,
        organization.userId,
        expect.objectContaining({ resetPasswordKey: "" }),
      );
      expect(memberActionsService.withdrawFromAccountRecovery).not.toHaveBeenCalled();
    });

    it("goes through the SDK when the flag is on", async () => {
      configService.getFeatureFlag.mockResolvedValue(true);
      memberActionsService.withdrawFromAccountRecovery.mockResolvedValue({ success: true });

      await service.withdraw(organization);

      expect(configService.getFeatureFlag).toHaveBeenCalledWith(FeatureFlag.AccountRecoverySdk);
      expect(memberActionsService.withdrawFromAccountRecovery).toHaveBeenCalledWith(organizationId);
      expect(
        organizationUserApiService.putOrganizationUserResetPasswordEnrollment,
      ).not.toHaveBeenCalled();
    });

    it("does not verify the member or prompt for a fingerprint", async () => {
      configService.getFeatureFlag.mockResolvedValue(true);
      memberActionsService.withdrawFromAccountRecovery.mockResolvedValue({ success: true });

      await service.withdraw(organization);

      expect(UserVerificationDialogComponent.open).not.toHaveBeenCalled();
      expect(AccountRecoveryTrustComponent.open).not.toHaveBeenCalled();
    });

    it.each([false, true])("reports success and syncs when the flag is %s", async (flag) => {
      configService.getFeatureFlag.mockResolvedValue(flag);
      memberActionsService.withdrawFromAccountRecovery.mockResolvedValue({ success: true });
      i18nService.t.mockReturnValue("Withdrawn.");

      await service.withdraw(organization);

      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "success", message: "Withdrawn." }),
      );
      expect(syncService.fullSync).toHaveBeenCalledWith(true);
    });

    it("throws the SDK error and skips the success path", async () => {
      configService.getFeatureFlag.mockResolvedValue(true);
      memberActionsService.withdrawFromAccountRecovery.mockResolvedValue({
        success: false,
        error: "Organization not found.",
      });

      await expect(service.withdraw(organization)).rejects.toThrow("Organization not found.");

      expect(toastService.showToast).not.toHaveBeenCalled();
      expect(syncService.fullSync).not.toHaveBeenCalled();
    });

    it("propagates an api failure and skips the success path", async () => {
      configService.getFeatureFlag.mockResolvedValue(false);
      organizationUserApiService.putOrganizationUserResetPasswordEnrollment.mockRejectedValue(
        new Error("nope"),
      );

      await expect(service.withdraw(organization)).rejects.toThrow("nope");

      expect(toastService.showToast).not.toHaveBeenCalled();
      expect(syncService.fullSync).not.toHaveBeenCalled();
    });
  });
});
