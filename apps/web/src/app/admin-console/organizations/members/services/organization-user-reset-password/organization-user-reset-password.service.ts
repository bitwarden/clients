import { Injectable } from "@angular/core";
import { firstValueFrom, map, switchMap } from "rxjs";

import {
  OrganizationUserApiService,
  OrganizationUserResetPasswordRequest,
} from "@bitwarden/admin-console/common";
import { OrganizationApiServiceAbstraction } from "@bitwarden/common/admin-console/abstractions/organization/organization-api.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { MasterPasswordServiceAbstraction } from "@bitwarden/common/key-management/master-password/abstractions/master-password.service.abstraction";
import {
  MasterPasswordAuthenticationData,
  MasterPasswordSalt,
  MasterPasswordUnlockData,
} from "@bitwarden/common/key-management/master-password/types/master-password.types";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { OrganizationId } from "@bitwarden/common/types/guid";
import { UserKey } from "@bitwarden/common/types/key";
import { KeyService } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import {
  Argon2KdfConfig,
  EncryptedString,
  EncryptService,
  EncString,
  KdfConfig,
  KdfType,
  PBKDF2KdfConfig,
} from "@bitwarden/legacy-crypto";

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
    private keyService: KeyService,
    private encryptService: EncryptService,
    private organizationUserApiService: OrganizationUserApiService,
    private organizationApiService: OrganizationApiServiceAbstraction,
    private i18nService: I18nService,
    private accountService: AccountService,
    private masterPasswordService: MasterPasswordServiceAbstraction,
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
    const encryptedKey = await this.encryptService.encapsulateKeyUnsigned(userKey, publicKey);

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
   * Decrypts the user's UserKey using the organization's private key and the stored reset password key.
   *
   * @deprecated Only used by {@link recoverAccount}; remove with it once the `AccountRecoverySdk`
   * feature flag is removed.
   */
  private async decryptUserKey(
    response: { encryptedPrivateKey: string; resetPasswordKey: string },
    orgId: OrganizationId,
  ): Promise<UserKey> {
    const orgSymKey = await firstValueFrom(
      this.accountService.activeAccount$.pipe(
        getUserId,
        switchMap((userId) => this.keyService.orgKeys$(userId)),
        map((orgKeys) => orgKeys?.[orgId as OrganizationId] ?? null),
      ),
    );

    if (orgSymKey == null) {
      throw new Error("No org key found");
    }

    const decPrivateKey = await this.encryptService.unwrapDecapsulationKey(
      new EncString(response.encryptedPrivateKey),
      orgSymKey,
    );

    return (await this.encryptService.decapsulateKeyUnsigned(
      new EncString(response.resetPasswordKey),
      decPrivateKey,
    )) as UserKey;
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
    const existingUserKey = await this.decryptUserKey(resetPasswordDetails, request.organizationId);

    // Prefer server-provided salt; fallback to normalized email for legacy servers
    // that don't yet return MasterPasswordSalt in the account-recovery details response.
    // TODO: PM-32059 — When salt is disconnected from email (Stage 3) we will no longer fall back to email.
    const salt: MasterPasswordSalt =
      typeof resetPasswordDetails.masterPasswordSalt === "string"
        ? (resetPasswordDetails.masterPasswordSalt as MasterPasswordSalt)
        : this.masterPasswordService.emailToSalt(email);

    const authenticationData =
      await this.masterPasswordService.makeMasterPasswordAuthenticationData(
        newMasterPassword,
        kdfConfig,
        salt,
      );

    const unlockData = await this.masterPasswordService.makeMasterPasswordUnlockData(
      newMasterPassword,
      kdfConfig,
      salt,
      existingUserKey,
    );

    return { authenticationData, unlockData };
  }
}
