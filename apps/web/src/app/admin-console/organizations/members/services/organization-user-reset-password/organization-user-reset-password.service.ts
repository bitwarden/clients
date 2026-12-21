import { Injectable } from "@angular/core";
import { firstValueFrom, map } from "rxjs";

import {
  OrganizationUserApiService,
  OrganizationUserResetPasswordRequest,
} from "@bitwarden/admin-console/common";
import { OrganizationApiServiceAbstraction } from "@bitwarden/common/admin-console/abstractions/organization/organization-api.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { MasterPasswordServiceAbstraction } from "@bitwarden/common/key-management/master-password/abstractions/master-password.service.abstraction";
import {
  fromSdkAuthenticationData,
  MasterPasswordAuthenticationData,
  MasterPasswordSalt,
  MasterPasswordUnlockData,
} from "@bitwarden/common/key-management/master-password/types/master-password.types";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { asUuid, SdkService } from "@bitwarden/common/platform/abstractions/sdk/sdk.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { OrganizationId } from "@bitwarden/common/types/guid";
import { UserKey } from "@bitwarden/common/types/key";
// eslint-disable-next-line no-restricted-imports
import {
  Argon2KdfConfig,
  EncryptedString,
  EncryptService,
  KdfConfig,
  KdfType,
  PBKDF2KdfConfig,
} from "@bitwarden/legacy-crypto";
import {
  EncString as SdkEncString,
  OrganizationId as SdkOrganizationId,
  UnsignedSharedKeyNamespace,
} from "@bitwarden/sdk-internal";

export type RecoverAccountRequest = {
  organizationUserId: string;
  organizationId: OrganizationId;
  resetMasterPassword: boolean;
  resetTwoFactor: boolean;
  /** Required when resetMasterPassword is true */
  newMasterPassword?: string;
  /** Required when resetMasterPassword is true */
  email?: string;
};

@Injectable({
  providedIn: "root",
})
export class OrganizationUserResetPasswordService {
  constructor(
    private encryptService: EncryptService,
    private organizationUserApiService: OrganizationUserApiService,
    private organizationApiService: OrganizationApiServiceAbstraction,
    private i18nService: I18nService,
    private accountService: AccountService,
    private masterPasswordService: MasterPasswordServiceAbstraction,
    private sdkService: SdkService,
  ) {}

  /**
   * Builds a recovery key for a user to recover their account.
   *
   * @param orgId desired organization
   * @param userKey user key
   * @param trustedPublicKeys public keys of organizations that the user trusts
   */
  async buildRecoveryKey(
    orgId: string,
    userKey: UserKey,
    trustedPublicKeys: Uint8Array[],
  ): Promise<EncryptedString | undefined> {
    if (userKey == null) {
      throw new Error("User key is required for recovery.");
    }

    // Retrieve Public Key
    const orgKeys = await this.organizationApiService.getKeys(orgId);
    if (orgKeys == null) {
      throw new Error(this.i18nService.t("resetPasswordOrgKeysError"));
    }

    const publicKey = Utils.fromB64ToArray(orgKeys.publicKey);

    if (
      !trustedPublicKeys.some(
        (key) => Utils.fromArrayToHex(key) === Utils.fromArrayToHex(publicKey),
      )
    ) {
      throw new Error("Untrusted public key");
    }

    // RSA Encrypt user key with organization's public key
    const encryptedKey = await this.encryptService.encapsulateKeyUnsigned(
      userKey,
      publicKey,
      UnsignedSharedKeyNamespace.AccountRecovery,
    );

    return encryptedKey.encryptedString;
  }

  /**
   * Recovers an organization user's account by optionally resetting their master password
   * and/or two-step login.
   *
   * @deprecated Use `MemberActionsService.recoverAccount`, which recovers the account through the
   * SDK, when the `AccountRecoverySdk` feature flag is on. Remove with the flag.
   */
  async recoverAccount(request: RecoverAccountRequest): Promise<void> {
    const passwordData = request.resetMasterPassword
      ? await this.makeAuthAndUnlockData(request)
      : undefined;

    const organizationUserResetPasswordRequest = new OrganizationUserResetPasswordRequest(
      request.resetMasterPassword,
      request.resetTwoFactor,
      passwordData?.authenticationData,
      passwordData?.unlockData,
    );

    await this.organizationUserApiService.putOrganizationUserRecoverAccount(
      request.organizationId,
      request.organizationUserId,
      organizationUserResetPasswordRequest,
    );
  }

  /**
   * Constructs the appropriate KDF config from reset password details response.
   *
   * @deprecated Only used by {@link recoverAccount}; remove with it once the `AccountRecoverySdk`
   * feature flag is removed.
   */
  private buildKdfConfig(response: {
    kdf: KdfType;
    kdfIterations: number;
    kdfMemory?: number;
    kdfParallelism?: number;
  }): KdfConfig {
    switch (response.kdf) {
      case KdfType.PBKDF2_SHA256:
        return new PBKDF2KdfConfig(response.kdfIterations);
      case KdfType.Argon2id:
        if (response.kdfMemory == null || response.kdfParallelism == null) {
          throw new Error("Invalid KDF configuration");
        }
        return new Argon2KdfConfig(
          response.kdfIterations,
          response.kdfMemory,
          response.kdfParallelism,
        );
      default:
        throw new Error("Unsupported KDF type");
    }
  }

  /**
   * Derives the new master password's authentication and unlock data for {@link recoverAccount}.
   *
   * @deprecated Only used by {@link recoverAccount}; remove with it once the `AccountRecoverySdk`
   * feature flag is removed.
   */
  private async makeAuthAndUnlockData(request: RecoverAccountRequest): Promise<{
    authenticationData: MasterPasswordAuthenticationData;
    unlockData: MasterPasswordUnlockData;
  }> {
    const newMasterPassword = request.newMasterPassword;
    if (Utils.isNullOrWhitespace(newMasterPassword) || newMasterPassword == undefined) {
      throw new Error(this.i18nService.t("resetPasswordNewPasswordRequired"));
    }

    const email = request.email;
    if (Utils.isNullOrWhitespace(email) || email == undefined) {
      throw new Error(this.i18nService.t("emailRequired"));
    }

    const resetPasswordDetails =
      await this.organizationUserApiService.getOrganizationUserResetPasswordDetails(
        request.organizationId,
        request.organizationUserId,
      );

    if (resetPasswordDetails == null) {
      throw new Error(this.i18nService.t("resetPasswordDetailsError"));
    }

    const kdfConfig = this.buildKdfConfig(resetPasswordDetails);

    // Prefer server-provided salt; fallback to normalized email for legacy servers
    // that don't yet return MasterPasswordSalt in the account-recovery details response.
    // TODO: PM-32059 — When salt is disconnected from email (Stage 3) we will no longer fall back to email.
    const salt: MasterPasswordSalt =
      typeof resetPasswordDetails.masterPasswordSalt === "string"
        ? (resetPasswordDetails.masterPasswordSalt as MasterPasswordSalt)
        : this.masterPasswordService.emailToSalt(email);

    const userId = await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId));

    // The SDK recovers the member's current user key, also when the account recovery key still
    // holds the V1 user key of a member who upgraded to V2.
    return await firstValueFrom(
      this.sdkService.userClient$(userId).pipe(
        map((sdk) => {
          using ref = sdk.take();
          const response = ref.value
            .account_recovery_administrator()
            .make_account_recovery_master_password(
              asUuid<SdkOrganizationId>(request.organizationId),
              {
                wrappedOrganizationPrivateKey:
                  resetPasswordDetails.encryptedPrivateKey as SdkEncString,
                accountRecoveryKey: resetPasswordDetails.resetPasswordKey,
                v2UpgradeToken: resetPasswordDetails.v2UpgradeToken?.toV2UpgradeToken(),
                kdf: kdfConfig.toSdkConfig(),
                salt,
                newMasterPassword,
              },
            );

          return {
            authenticationData: fromSdkAuthenticationData(response.authenticationData),
            unlockData: MasterPasswordUnlockData.fromSdk(response.unlockData),
          };
        }),
      ),
    );
  }
}
