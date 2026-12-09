import { AsyncPipe, NgIf } from "@angular/common";
import { ChangeDetectionStrategy, Component, Inject, inject, viewChild } from "@angular/core";
import { FormBuilder, ReactiveFormsModule } from "@angular/forms";
import { catchError, combineLatest, defer, map, of, startWith, switchMap } from "rxjs";

import { OrganizationUserApiService } from "@bitwarden/admin-console/common";
import { InputPasswordComponent, InputPasswordFlow } from "@bitwarden/auth/angular";
import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { OrganizationUserType, PolicyType } from "@bitwarden/common/admin-console/enums";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { OrganizationId } from "@bitwarden/common/types/guid";
import {
  AsyncActionsModule,
  ButtonModule,
  CalloutModule,
  CheckboxModule,
  DIALOG_DATA,
  DialogConfig,
  DialogModule,
  DialogRef,
  DialogService,
  FormFieldModule,
  LinkModule,
  ToastService,
} from "@bitwarden/components";
import { AccountRecoveryAction } from "@bitwarden/sdk-internal";
import { I18nPipe } from "@bitwarden/ui-common";

import { MemberActionsService } from "../../services/member-actions/member-actions.service";
import { OrganizationUserResetPasswordService } from "../../services/organization-user-reset-password/organization-user-reset-password.service";

/**
 * Encapsulates a few key data inputs needed to initiate an account recovery
 * process for the organization user in question.
 */
export type AccountRecoveryDialogData = {
  /**
   * The organization user's full name
   */
  name: string;

  /**
   * The organization user's email address
   */
  email: string;

  /**
   * The `organizationUserId` for the user
   */
  organizationUserId: string;

  /**
   * The organization's `organizationId`
   */
  organizationId: OrganizationId;

  /**
   * The organization user's role type, used to determine policy exemption
   */
  organizationUserType: OrganizationUserType;

  /**
   * Whether the organization user currently has two-step login enabled.
   * Used to disable the reset two-step login option when not applicable.
   */
  twoFactorEnabled: boolean;
};

export const AccountRecoveryDialogResultType = {
  Ok: "ok",
} as const;

export type AccountRecoveryDialogResultType =
  (typeof AccountRecoveryDialogResultType)[keyof typeof AccountRecoveryDialogResultType];

/**
 * Account recovery dialog used to selectively reset an organization user's
 * master password, two-step login, or both.
 */
@Component({
  standalone: true,
  selector: "app-account-recovery-dialog",
  templateUrl: "account-recovery-dialog.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AsyncActionsModule,
    AsyncPipe,
    ButtonModule,
    CalloutModule,
    CheckboxModule,
    DialogModule,
    FormFieldModule,
    LinkModule,
    NgIf,
    ReactiveFormsModule,
    I18nPipe,
    InputPasswordComponent,
  ],
})
export class AccountRecoveryDialogComponent {
  protected readonly inputPasswordComponent = viewChild(InputPasswordComponent);

  // Injected with `inject()` rather than through the constructor: MemberActionsService imports
  // MemberDialogManagerService, which imports this component, so the constructor parameter type
  // would be read before the import cycle resolves.
  private readonly configService = inject(ConfigService);
  private readonly memberActionsService = inject(MemberActionsService);

  /** True when the target user is exempt from policies (Admin or Owner role). */
  private readonly targetUserExemptFromPolicies =
    this.dialogData.organizationUserType === OrganizationUserType.Owner ||
    this.dialogData.organizationUserType === OrganizationUserType.Admin;

  readonly masterPasswordPolicyOptions$ = this.targetUserExemptFromPolicies
    ? of(undefined)
    : this.accountService.activeAccount$.pipe(
        getUserId,
        switchMap((userId) =>
          this.policyService.policies$(userId).pipe(
            map((policies) =>
              policies.filter(
                (p) =>
                  p.type === PolicyType.MasterPassword &&
                  p.enabled &&
                  p.organizationId === this.dialogData.organizationId,
              ),
            ),
            switchMap((policies) =>
              this.policyService.masterPasswordPolicyOptions$(userId, policies),
            ),
          ),
        ),
      );

  /** True when the org has the Require Two-Step Login policy enabled and the target user is subject to it. */
  readonly twoFactorPolicyEnabled$ = this.targetUserExemptFromPolicies
    ? of(false)
    : this.accountService.activeAccount$.pipe(
        getUserId,
        switchMap((userId) => this.policyService.policies$(userId)),
        map((policies) =>
          policies.some(
            (p) =>
              p.type === PolicyType.TwoFactorAuthentication &&
              p.enabled &&
              p.organizationId === this.dialogData.organizationId,
          ),
        ),
      );

  readonly inputPasswordFlow = InputPasswordFlow.ChangePasswordDelegation;

  protected readonly form = this.formBuilder.group({
    resetMasterPassword: [true],
    resetTwoFactor: [{ value: false, disabled: !this.dialogData.twoFactorEnabled }],
  });

  protected readonly showOtherOrganizationsCallout$ = combineLatest([
    defer(() =>
      this.organizationUserApiService.getOrganizationUserResetPasswordDetails(
        this.dialogData.organizationId,
        this.dialogData.organizationUserId,
      ),
    ).pipe(
      map((details) => details.isMemberOfOtherOrganizations),
      // Submitting fetches the details again and surfaces any error there
      catchError(() => of(false)),
    ),
    this.form.controls.resetMasterPassword.valueChanges.pipe(
      startWith(this.form.controls.resetMasterPassword.value),
    ),
  ]).pipe(
    map(
      ([isMemberOfOtherOrganizations, resetMasterPassword]) =>
        isMemberOfOtherOrganizations && resetMasterPassword === true,
    ),
  );

  private readonly configService = inject(ConfigService);

  constructor(
    @Inject(DIALOG_DATA) protected readonly dialogData: AccountRecoveryDialogData,
    private readonly accountService: AccountService,
    private readonly dialogRef: DialogRef<AccountRecoveryDialogResultType>,
    private readonly formBuilder: FormBuilder,
    private readonly i18nService: I18nService,
    private readonly policyService: PolicyService,
    private readonly resetPasswordService: OrganizationUserResetPasswordService,
    private readonly toastService: ToastService,
    private readonly organizationUserApiService: OrganizationUserApiService,
  ) {}

  readonly handlePrimaryButtonClick = async () => {
    const { resetMasterPassword, resetTwoFactor } = this.form.value;
    let newPassword: string | undefined;

    if (resetMasterPassword) {
      const inputPasswordComponent = this.inputPasswordComponent();
      if (!inputPasswordComponent) {
        throw new Error("InputPasswordComponent is not initialized");
      }

      const passwordInputResult = await inputPasswordComponent.submit();
      if (!passwordInputResult) {
        return;
      }
      newPassword = passwordInputResult.newPassword;
    }

    if (await this.configService.getFeatureFlag(FeatureFlag.AccountRecoverySdk)) {
      const result = await this.memberActionsService.recoverAccount(
        this.dialogData.organizationId,
        this.dialogData.organizationUserId,
        this.buildRecoveryAction(
          resetMasterPassword ?? false,
          resetTwoFactor ?? false,
          newPassword,
        ),
      );
      if (result.success === false) {
        throw new Error(result.error);
      }
    } else {
      await this.resetPasswordService.recoverAccount({
        organizationUserId: this.dialogData.organizationUserId,
        organizationId: this.dialogData.organizationId,
        resetMasterPassword: resetMasterPassword ?? false,
        resetTwoFactor: resetTwoFactor ?? false,
        newMasterPassword: newPassword,
        email: this.dialogData.email,
      });
    }

    this.toastService.showToast({
      variant: "success",
      title: "",
      // The Members v2 page uses the "Member {actioned}" copy; the v1 page keeps its copy.
      message: this.i18nService.t(
        (await this.configService.getFeatureFlag(FeatureFlag.MembersTableV2))
          ? "memberAccountRecovered"
          : "recoverAccountSuccess",
      ),
    });

    await this.dialogRef.close(AccountRecoveryDialogResultType.Ok);
  };

  /**
   * Maps the options the admin picked onto the SDK's recovery action. The new master password is
   * only read when resetting it, and has already passed the password strength and policy checks
   * of the input password component.
   */
  private buildRecoveryAction(
    resetMasterPassword: boolean,
    resetTwoFactor: boolean,
    newMasterPassword: string | undefined,
  ): AccountRecoveryAction {
    if (!resetMasterPassword) {
      if (!resetTwoFactor) {
        // The save button is disabled while neither option is checked
        throw new Error("No account recovery option selected");
      }
      return "resetTwoFactor";
    }

    if (newMasterPassword == null) {
      throw new Error("A new master password is required to reset the master password");
    }
    const masterPasswordReset = { newMasterPassword, email: this.dialogData.email };

    return resetTwoFactor
      ? { resetMasterPasswordAndTwoFactor: masterPasswordReset }
      : { resetMasterPassword: masterPasswordReset };
  }

  /**
   * Strongly typed helper to open an `AccountRecoveryDialogComponent`
   * @param dialogService Instance of the dialog service that will be used to open the dialog
   * @param dialogConfig Configuration for the dialog
   */
  static readonly open = (
    dialogService: DialogService,
    dialogConfig: DialogConfig<AccountRecoveryDialogData, AccountRecoveryDialogResultType>,
  ) => {
    return dialogService.open<AccountRecoveryDialogResultType, AccountRecoveryDialogData>(
      AccountRecoveryDialogComponent,
      dialogConfig,
    );
  };
}
