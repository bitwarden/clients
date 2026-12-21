import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { Observable } from "rxjs";

import {
  OrganizationUserApiService,
  OrganizationUserResetPasswordDetailsResponse,
} from "@bitwarden/admin-console/common";
import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { OrganizationUserType } from "@bitwarden/common/admin-console/enums";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { OrganizationId } from "@bitwarden/common/types/guid";
import { DIALOG_DATA, DialogRef, ToastService } from "@bitwarden/components";

import { MemberActionsService } from "../../services/member-actions/member-actions.service";
import { OrganizationUserResetPasswordService } from "../../services/organization-user-reset-password/organization-user-reset-password.service";

import {
  AccountRecoveryDialogComponent,
  AccountRecoveryDialogData,
} from "./account-recovery-dialog.component";

describe("AccountRecoveryDialogComponent", () => {
  const dialogData: AccountRecoveryDialogData = {
    name: "Member",
    email: "member@example.com",
    organizationUserId: "organization-user-id",
    organizationId: "organization-id" as OrganizationId,
    organizationUserType: OrganizationUserType.Owner,
    twoFactorEnabled: false,
  };

  let organizationUserApiService: MockProxy<OrganizationUserApiService>;
  let configService: MockProxy<ConfigService>;
  let memberActionsService: MockProxy<MemberActionsService>;
  let resetPasswordService: MockProxy<OrganizationUserResetPasswordService>;
  let i18nService: MockProxy<I18nService>;
  let toastService: MockProxy<ToastService>;
  let dialogRef: MockProxy<DialogRef>;
  let component: AccountRecoveryDialogComponent;

  beforeEach(() => {
    organizationUserApiService = mock<OrganizationUserApiService>();
    configService = mock<ConfigService>();
    memberActionsService = mock<MemberActionsService>();
    resetPasswordService = mock<OrganizationUserResetPasswordService>();
    i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);
    toastService = mock<ToastService>();
    dialogRef = mock<DialogRef>();

    TestBed.configureTestingModule({
      imports: [AccountRecoveryDialogComponent],
      providers: [
        { provide: DIALOG_DATA, useValue: dialogData },
        { provide: AccountService, useValue: mock<AccountService>() },
        { provide: DialogRef, useValue: dialogRef },
        { provide: I18nService, useValue: i18nService },
        { provide: PolicyService, useValue: mock<PolicyService>() },
        { provide: OrganizationUserResetPasswordService, useValue: resetPasswordService },
        { provide: ToastService, useValue: toastService },
        { provide: OrganizationUserApiService, useValue: organizationUserApiService },
        { provide: ConfigService, useValue: configService },
        { provide: MemberActionsService, useValue: memberActionsService },
      ],
    }).overrideComponent(AccountRecoveryDialogComponent, {
      set: { template: "", imports: [] },
    });

    component = TestBed.createComponent(AccountRecoveryDialogComponent).componentInstance;
  });

  const mockDetails = (isMemberOfOtherOrganizations: boolean) =>
    organizationUserApiService.getOrganizationUserResetPasswordDetails.mockResolvedValue(
      new OrganizationUserResetPasswordDetailsResponse({
        IsMemberOfOtherOrganizations: isMemberOfOtherOrganizations,
      }),
    );

  /** Subscribes to the callout state and returns a function reading its latest value. */
  const watchCallout = () => {
    let latest: boolean | undefined;
    const callout$: Observable<boolean> = component["showOtherOrganizationsCallout$"];
    callout$.subscribe((value) => (latest = value));
    return () => latest;
  };

  it("shows the callout when the user belongs to another organization", async () => {
    mockDetails(true);

    const callout = watchCallout();
    await Promise.resolve();

    expect(callout()).toBe(true);
    expect(organizationUserApiService.getOrganizationUserResetPasswordDetails).toHaveBeenCalledWith(
      dialogData.organizationId,
      dialogData.organizationUserId,
    );
  });

  it("hides the callout when the user does not belong to another organization", async () => {
    mockDetails(false);

    const callout = watchCallout();
    await Promise.resolve();

    expect(callout()).toBe(false);
  });

  it("hides the callout while resetting the master password is unchecked", async () => {
    mockDetails(true);

    const callout = watchCallout();
    await Promise.resolve();
    component["form"].controls.resetMasterPassword.setValue(false);

    expect(callout()).toBe(false);

    component["form"].controls.resetMasterPassword.setValue(true);

    expect(callout()).toBe(true);
  });

  it("hides the callout when the details request fails", async () => {
    organizationUserApiService.getOrganizationUserResetPasswordDetails.mockRejectedValue(
      new Error("request failed"),
    );

    const callout = watchCallout();
    await Promise.resolve();
    await Promise.resolve();

    expect(callout()).toBe(false);
  });

  it("hides the callout when the server does not return other organization membership", async () => {
    organizationUserApiService.getOrganizationUserResetPasswordDetails.mockResolvedValue(
      new OrganizationUserResetPasswordDetailsResponse({}),
    );

    const callout = watchCallout();
    await Promise.resolve();

    expect(callout()).toBe(false);
  });

  describe("recovering the account", () => {
    const newMasterPassword = "new-master-password";

    /**
     * Sets the options the admin picked. The two-step login control is disabled in the default
     * dialog data, so it is enabled here to mirror a member who has two-step login on.
     */
    const pickOptions = (resetMasterPassword: boolean, resetTwoFactor: boolean) => {
      const controls = component["form"].controls;
      controls.resetTwoFactor.enable();
      controls.resetMasterPassword.setValue(resetMasterPassword);
      controls.resetTwoFactor.setValue(resetTwoFactor);
    };

    /**
     * Stands in for the input password component, which runs the strength and policy checks and
     * resolves with nothing when the password is rejected.
     */
    const stubPasswordInput = (result: { newPassword: string } | undefined) => {
      const submit = jest.fn().mockResolvedValue(result);
      Object.defineProperty(component, "inputPasswordComponent", { value: () => ({ submit }) });
      return submit;
    };
    const enterNewMasterPassword = () => stubPasswordInput({ newPassword: newMasterPassword });

    const submit = () => component.handlePrimaryButtonClick();

    describe("when the AccountRecoverySdk flag is on", () => {
      beforeEach(() => {
        configService.getFeatureFlag.mockImplementation(
          async (flag) => flag === FeatureFlag.AccountRecoverySdk,
        );
        memberActionsService.recoverAccount.mockResolvedValue({ success: true });
      });

      it("resets only the master password through the SDK", async () => {
        pickOptions(true, false);
        enterNewMasterPassword();

        await submit();

        expect(memberActionsService.recoverAccount).toHaveBeenCalledWith(
          dialogData.organizationId,
          dialogData.organizationUserId,
          { type: "resetMasterPassword", newMasterPassword, email: dialogData.email },
        );
        expect(resetPasswordService.recoverAccount).not.toHaveBeenCalled();
      });

      it("resets only two-step login through the SDK without asking for a password", async () => {
        pickOptions(false, true);
        const passwordSubmit = enterNewMasterPassword();

        await submit();

        expect(passwordSubmit).not.toHaveBeenCalled();
        expect(memberActionsService.recoverAccount).toHaveBeenCalledWith(
          dialogData.organizationId,
          dialogData.organizationUserId,
          { type: "resetTwoFactor" },
        );
        expect(resetPasswordService.recoverAccount).not.toHaveBeenCalled();
      });

      it("resets both the master password and two-step login through the SDK", async () => {
        pickOptions(true, true);
        enterNewMasterPassword();

        await submit();

        expect(memberActionsService.recoverAccount).toHaveBeenCalledWith(
          dialogData.organizationId,
          dialogData.organizationUserId,
          { type: "resetMasterPasswordAndTwoFactor", newMasterPassword, email: dialogData.email },
        );
        expect(resetPasswordService.recoverAccount).not.toHaveBeenCalled();
      });

      it("shows a success toast and closes the dialog after recovering", async () => {
        pickOptions(false, true);

        await submit();

        expect(toastService.showToast).toHaveBeenCalledWith(
          expect.objectContaining({ variant: "success" }),
        );
        expect(dialogRef.close).toHaveBeenCalledWith("ok");
      });

      it("does not recover the account when the new master password is rejected", async () => {
        pickOptions(true, false);
        stubPasswordInput(undefined);

        await submit();

        expect(memberActionsService.recoverAccount).not.toHaveBeenCalled();
        expect(dialogRef.close).not.toHaveBeenCalled();
      });

      it("throws without calling the SDK when neither option is selected", async () => {
        pickOptions(false, false);

        await expect(submit()).rejects.toThrow("No account recovery option selected");

        expect(memberActionsService.recoverAccount).not.toHaveBeenCalled();
        expect(toastService.showToast).not.toHaveBeenCalled();
        expect(dialogRef.close).not.toHaveBeenCalled();
      });

      it("throws the SDK's error and keeps the dialog open when recovery fails", async () => {
        pickOptions(false, true);
        memberActionsService.recoverAccount.mockResolvedValue({
          success: false,
          error: "Member is not enrolled in account recovery.",
        });

        await expect(submit()).rejects.toThrow("Member is not enrolled in account recovery.");

        expect(toastService.showToast).not.toHaveBeenCalled();
        expect(dialogRef.close).not.toHaveBeenCalled();
      });
    });

    describe("when the AccountRecoverySdk flag is off", () => {
      beforeEach(() => {
        configService.getFeatureFlag.mockResolvedValue(false);
        resetPasswordService.recoverAccount.mockResolvedValue();
      });

      it("recovers the account through the legacy service", async () => {
        pickOptions(true, true);
        enterNewMasterPassword();

        await submit();

        expect(resetPasswordService.recoverAccount).toHaveBeenCalledWith({
          organizationUserId: dialogData.organizationUserId,
          organizationId: dialogData.organizationId,
          resetMasterPassword: true,
          resetTwoFactor: true,
          newMasterPassword,
          email: dialogData.email,
        });
        expect(memberActionsService.recoverAccount).not.toHaveBeenCalled();
        expect(dialogRef.close).toHaveBeenCalledWith("ok");
      });
    });
  });

  describe("success toast", () => {
    const recover = async () => {
      component["form"].controls.resetMasterPassword.setValue(false);
      await component.handlePrimaryButtonClick();
    };

    it("uses the Members v2 copy when the flag is on", async () => {
      configService.getFeatureFlag.mockImplementation(
        async (flag) => flag === FeatureFlag.MembersTableV2,
      );

      await recover();

      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "success", message: "memberAccountRecovered" }),
      );
    });

    it("keeps the v1 copy when the flag is off", async () => {
      configService.getFeatureFlag.mockResolvedValue(false);

      await recover();

      expect(toastService.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "success", message: "recoverAccountSuccess" }),
      );
    });
  });
});
