import { inject, Injectable } from "@angular/core";
import { lastValueFrom } from "rxjs";

import {
  OrganizationUserApiService,
  OrganizationUserResetPasswordEnrollmentRequest,
} from "@bitwarden/admin-console/common";
import { UserVerificationDialogComponent } from "@bitwarden/auth/angular";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { VerificationType } from "@bitwarden/common/auth/enums/verification-type";
import { VerificationWithSecret } from "@bitwarden/common/auth/types/verification";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { SyncService } from "@bitwarden/common/vault/abstractions/sync/sync.service.abstraction";
import { DialogService, ToastService } from "@bitwarden/components";
import { AccountRecoveryTrustComponent } from "@bitwarden/key-management-ui";
import { AccountRecoveryEnrollmentVerification } from "@bitwarden/sdk-internal";

import { MemberActionsService } from "../member-actions/member-actions.service";

/**
 * Enrolls the active member in an organization's account recovery (master password reset).
 *
 * Enrollment escrows the member's user key against the organization's public key, so it is gated
 * behind user verification and a fingerprint prompt the member must confirm.
 */
@Injectable({ providedIn: "root" })
export class AccountRecoveryEnrollmentService {
  private readonly dialogService = inject(DialogService);
  private readonly organizationUserApiService = inject(OrganizationUserApiService);
  private readonly i18nService = inject(I18nService);
  private readonly syncService = inject(SyncService);
  private readonly logService = inject(LogService);
  private readonly toastService = inject(ToastService);
  private readonly configService = inject(ConfigService);
  private readonly memberActionsService = inject(MemberActionsService);

  /**
   * Prompts the member to verify themselves and to confirm the organization's fingerprint, then
   * enrolls them. Returns without enrolling if the member cancels or verification fails.
   */
  async enroll(organization: Organization): Promise<void> {
    const result = await UserVerificationDialogComponent.open(this.dialogService, {
      title: "enrollAccountRecovery",
      calloutOptions: {
        text: "resetPasswordEnrollmentWarning",
        type: "warning",
      },
      verificationType: {
        type: "custom",
        verificationFn: async (secret: VerificationWithSecret) => {
          await this.enrollThroughSdk(organization, secret);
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
   * Enrolls through the SDK, which fetches the organization's public key, derives its fingerprint,
   * builds the account recovery key and posts the enrollment.
   *
   * This client only shows the member the fingerprint the SDK derived and passes back the one they
   * confirmed. The SDK fetches the key again and refuses to encapsulate if it does not match, so a
   * key swapped between the two calls cannot be enrolled against.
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
