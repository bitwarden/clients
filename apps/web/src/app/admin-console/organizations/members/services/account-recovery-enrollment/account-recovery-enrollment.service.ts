import { inject, Injectable } from "@angular/core";
import { firstValueFrom, lastValueFrom } from "rxjs";

import {
  OrganizationUserApiService,
  OrganizationUserResetPasswordEnrollmentRequest,
} from "@bitwarden/admin-console/common";
import { UserVerificationDialogComponent } from "@bitwarden/auth/angular";
import { OrganizationApiServiceAbstraction } from "@bitwarden/common/admin-console/abstractions/organization/organization-api.service.abstraction";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { UserVerificationService } from "@bitwarden/common/auth/abstractions/user-verification/user-verification.service.abstraction";
import { VerificationType } from "@bitwarden/common/auth/enums/verification-type";
import { VerificationWithSecret } from "@bitwarden/common/auth/types/verification";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { SyncService } from "@bitwarden/common/vault/abstractions/sync/sync.service.abstraction";
import { DialogService, ToastService } from "@bitwarden/components";
import { KeyService } from "@bitwarden/key-management";
import { AccountRecoveryTrustComponent } from "@bitwarden/key-management-ui";
import { AccountRecoveryEnrollmentVerification } from "@bitwarden/sdk-internal";

import { MemberActionsService } from "../member-actions/member-actions.service";
import { OrganizationUserResetPasswordService } from "../organization-user-reset-password/organization-user-reset-password.service";

/**
 * Enrolls the active member in an organization's account recovery (master password reset).
 *
 * Enrollment escrows the member's user key against the organization's public key, so it is gated
 * behind user verification and a fingerprint prompt the member must confirm.
 */
@Injectable({ providedIn: "root" })
export class AccountRecoveryEnrollmentService {
  private readonly dialogService = inject(DialogService);
  private readonly resetPasswordService = inject(OrganizationUserResetPasswordService);
  private readonly organizationUserApiService = inject(OrganizationUserApiService);
  private readonly i18nService = inject(I18nService);
  private readonly syncService = inject(SyncService);
  private readonly logService = inject(LogService);
  private readonly userVerificationService = inject(UserVerificationService);
  private readonly toastService = inject(ToastService);
  private readonly keyService = inject(KeyService);
  private readonly accountService = inject(AccountService);
  private readonly organizationApiService = inject(OrganizationApiServiceAbstraction);
  private readonly configService = inject(ConfigService);
  private readonly memberActionsService = inject(MemberActionsService);

  /**
   * Prompts the member to verify themselves and to confirm the organization's fingerprint, then
   * enrolls them. Returns without enrolling if the member cancels or verification fails.
   */
  async enroll(organization: Organization): Promise<void> {
    const useSdk = await this.configService.getFeatureFlag(FeatureFlag.AccountRecoverySdk);

    const result = await UserVerificationDialogComponent.open(this.dialogService, {
      title: "enrollAccountRecovery",
      calloutOptions: {
        text: "resetPasswordEnrollmentWarning",
        type: "warning",
      },
      verificationType: {
        type: "custom",
        verificationFn: async (secret: VerificationWithSecret) => {
          if (useSdk) {
            await this.enrollThroughSdk(organization, secret);
          } else {
            await this.enrollThroughApi(organization, secret);
          }
          return true;
        },
      },
    });

    // User canceled enrollment
    if (result.userAction === "cancel") {
      return;
    }

    // Enrollment failed
    if (!result.verificationSuccess) {
      return;
    }

    // Enrollment succeeded
    try {
      this.toastService.showToast({
        variant: "success",
        message: this.i18nService.t("enrollPasswordResetSuccess"),
      });
      await this.syncService.fullSync(true);
    } catch (e) {
      this.logService.error(e);
    }
  }

  /**
   * Withdraws the member from the organization's account recovery, clearing the recovery key the
   * organization holds.
   *
   * Withdrawal is not gated behind user verification or a fingerprint prompt: it removes a key
   * rather than escrowing one, so there is nothing to misdirect and nothing for a prover to gain.
   *
   * Throws if the withdrawal fails, so the caller can surface the error.
   */
  async withdraw(organization: Organization): Promise<void> {
    if (await this.configService.getFeatureFlag(FeatureFlag.AccountRecoverySdk)) {
      const result = await this.memberActionsService.withdrawFromAccountRecovery(organization.id);
      if (result.success === false) {
        throw new Error(result.error);
      }
    } else {
      const request = new OrganizationUserResetPasswordEnrollmentRequest();
      request.masterPasswordHash = "ignored";
      request.resetPasswordKey = "";
      await this.organizationUserApiService.putOrganizationUserResetPasswordEnrollment(
        organization.id,
        organization.userId,
        request,
      );
    }

    this.toastService.showToast({
      variant: "success",
      message: this.i18nService.t("withdrawPasswordResetSuccess"),
    });
    await this.syncService.fullSync(true);
  }

  /**
   * Enrolls through the SDK, which fetches the organization's public key, derives the fingerprint
   * phrase, builds the account recovery key and posts the enrollment.
   *
   * This client only shows the member the phrase the SDK derived and passes back the one they
   * confirmed. The SDK re-derives the phrase from the key it is about to use and refuses to
   * encapsulate if they differ, so a key swapped between the two calls cannot be enrolled against.
   */
  private async enrollThroughSdk(
    organization: Organization,
    secret: VerificationWithSecret,
  ): Promise<void> {
    const verification = this.toSdkVerification(secret);
    const organizationId = organization.id;

    const fingerprint =
      await this.memberActionsService.getAccountRecoveryFingerprint(organizationId);

    const dialogRef = AccountRecoveryTrustComponent.open(this.dialogService, {
      name: organization.name,
      orgId: organizationId,
      fingerprint,
    });
    if ((await lastValueFrom(dialogRef.closed)) !== true) {
      throw new Error("Organization not trusted, aborting account recovery enrollment");
    }

    const result = await this.memberActionsService.enrollInAccountRecovery(
      organizationId,
      verification,
      fingerprint,
    );
    if (result.success === false) {
      // The verification dialog reports every thrown error as "verification failed", which would
      // tell a member whose fingerprint did not match that their master password was wrong and
      // invite them to retype it. Show the real reason first.
      this.toastService.showToast({
        variant: "error",
        title: this.i18nService.t("error"),
        message: result.error,
      });
      throw new Error(result.error);
    }
  }

  /**
   * The pre-SDK path: derives the fingerprint from the organization's public key locally, builds
   * the account recovery key in TypeScript and posts it through the api service.
   */
  private async enrollThroughApi(
    organization: Organization,
    secret: VerificationWithSecret,
  ): Promise<void> {
    const activeAccount = await firstValueFrom(this.accountService.activeAccount$);
    if (activeAccount == null) {
      throw new Error("No active account found");
    }
    const activeUserId = activeAccount.id;

    const publicKey = Utils.fromB64ToArray(
      (await this.organizationApiService.getKeys(organization.id)).publicKey,
    );

    const request =
      await this.userVerificationService.buildRequest<OrganizationUserResetPasswordEnrollmentRequest>(
        secret,
      );
    const dialogRef = AccountRecoveryTrustComponent.open(this.dialogService, {
      name: organization.name,
      orgId: organization.id,
      publicKey,
    });
    if ((await lastValueFrom(dialogRef.closed)) !== true) {
      throw new Error("Organization not trusted, aborting user key rotation");
    }

    const trustedOrgPublicKeys = [publicKey];
    const userKey = await firstValueFrom(this.keyService.userKey$(activeUserId));
    if (userKey == null) {
      throw new Error("No user key found");
    }

    request.resetPasswordKey = await this.resetPasswordService.buildRecoveryKey(
      organization.id,
      userKey,
      trustedOrgPublicKeys,
    );

    // Process the enrollment request, which is an endpoint that is
    // gated by a server-side check of the master password hash
    await this.organizationUserApiService.putOrganizationUserResetPasswordEnrollment(
      organization.id,
      organization.userId,
      request,
    );
  }

  /**
   * Maps the secret the member entered onto the SDK's verification type.
   *
   * The SDK derives the master password hash itself, so the plaintext password is handed over
   * rather than a hash. A PIN cannot be used: the server has no way to verify one for enrollment.
   */
  private toSdkVerification(secret: VerificationWithSecret): AccountRecoveryEnrollmentVerification {
    switch (secret.type) {
      case VerificationType.MasterPassword:
        return { masterPassword: secret.secret };
      case VerificationType.OTP:
        return { otp: secret.secret };
      default:
        throw new Error("Unsupported verification type for account recovery enrollment");
    }
  }
}
