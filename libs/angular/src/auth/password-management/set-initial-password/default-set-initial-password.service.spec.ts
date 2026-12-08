import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

// This import has been flagged as unallowed for this class. It may be involved in a circular dependency loop.
// eslint-disable-next-line no-restricted-imports
import {
  OrganizationUserApiService,
  OrganizationUserResetPasswordEnrollmentRequest,
} from "@bitwarden/admin-console/common";
// This import has been flagged as unallowed for this class. It may be involved in a circular dependency loop.
// eslint-disable-next-line no-restricted-imports
import {
  FakeUserDecryptionOptions as UserDecryptionOptions,
  InternalUserDecryptionOptionsServiceAbstraction,
} from "@bitwarden/auth/common";
import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { OrganizationApiServiceAbstraction } from "@bitwarden/common/admin-console/abstractions/organization/organization-api.service.abstraction";
import { OrganizationKeysResponse } from "@bitwarden/common/admin-console/models/response/organization-keys.response";
import { MasterPasswordApiService } from "@bitwarden/common/auth/abstractions/master-password-api.service.abstraction";
import { ForceSetPasswordReason } from "@bitwarden/common/auth/models/domain/force-set-password-reason";
import { SetPasswordRequest } from "@bitwarden/common/auth/models/request/set-password.request";
import { UpdateTdeOffboardingPasswordRequest } from "@bitwarden/common/auth/models/request/update-tde-offboarding-password.request";
import { SsoJitProvisionFinishService } from "@bitwarden/common/auth/sso-jit-provision-finish";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { AccountCryptographicStateService } from "@bitwarden/common/key-management/account-cryptography/account-cryptographic-state.service";
import { InternalMasterPasswordServiceAbstraction } from "@bitwarden/common/key-management/master-password/abstractions/master-password.service.abstraction";
import {
  MasterKeyWrappedUserKey,
  MasterPasswordAuthenticationData,
  MasterPasswordAuthenticationHash,
  MasterPasswordSalt,
  MasterPasswordUnlockData,
} from "@bitwarden/common/key-management/master-password/types/master-password.types";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { SdkService } from "@bitwarden/common/platform/abstractions/sdk/sdk.service";
import { makeEncString, makeSymmetricCryptoKey } from "@bitwarden/common/spec";
import { OrganizationId, UserId } from "@bitwarden/common/types/guid";
import { UserKey } from "@bitwarden/common/types/key";
import { KdfConfigService, KeyService } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import {
  DEFAULT_KDF_CONFIG,
  EncryptService,
  EncString,
  fromSdkKdfConfig,
  SymmetricCryptoKey,
} from "@bitwarden/legacy-crypto";
import {
  JitMasterPasswordRegistrationResponse,
  SignedPublicKey,
  WrappedAccountCryptographicState,
} from "@bitwarden/sdk-internal";
import { UnlockService } from "@bitwarden/unlock";

import { DefaultSetInitialPasswordService } from "./default-set-initial-password.service.implementation";
import {
  InitializeJitPasswordCredentials,
  SetInitialPasswordService,
  SetInitialPasswordTdeOffboardingCredentials,
  SetInitialPasswordTdeUserWithPermissionCredentials,
} from "./set-initial-password.service.abstraction";

describe("DefaultSetInitialPasswordService", () => {
  let sut: SetInitialPasswordService;

  let apiService: MockProxy<ApiService>;
  let encryptService: MockProxy<EncryptService>;
  let i18nService: MockProxy<I18nService>;
  let kdfConfigService: MockProxy<KdfConfigService>;
  let keyService: MockProxy<KeyService>;
  let masterPasswordApiService: MockProxy<MasterPasswordApiService>;
  let masterPasswordService: MockProxy<InternalMasterPasswordServiceAbstraction>;
  let organizationApiService: MockProxy<OrganizationApiServiceAbstraction>;
  let organizationUserApiService: MockProxy<OrganizationUserApiService>;
  let userDecryptionOptionsService: MockProxy<InternalUserDecryptionOptionsServiceAbstraction>;
  let accountCryptographicStateService: MockProxy<AccountCryptographicStateService>;
  let unlockService: MockProxy<UnlockService>;
  let ssoJitProvisionFinishService: MockProxy<SsoJitProvisionFinishService>;
  let configService: MockProxy<ConfigService>;
  let sdkService: MockProxy<SdkService>;
  let enrollInAccountRecovery: jest.Mock;

  let userId: UserId;
  let userKey: UserKey;

  beforeEach(() => {
    apiService = mock<ApiService>();
    encryptService = mock<EncryptService>();
    i18nService = mock<I18nService>();
    kdfConfigService = mock<KdfConfigService>();
    keyService = mock<KeyService>();
    masterPasswordApiService = mock<MasterPasswordApiService>();
    masterPasswordService = mock<InternalMasterPasswordServiceAbstraction>();
    organizationApiService = mock<OrganizationApiServiceAbstraction>();
    organizationUserApiService = mock<OrganizationUserApiService>();
    userDecryptionOptionsService = mock<InternalUserDecryptionOptionsServiceAbstraction>();
    accountCryptographicStateService = mock<AccountCryptographicStateService>();
    unlockService = mock<UnlockService>();
    ssoJitProvisionFinishService = mock<SsoJitProvisionFinishService>();
    configService = mock<ConfigService>();
    sdkService = mock<SdkService>();

    // Flag defaults to off so the existing suite exercises the pre-SDK path unchanged.
    configService.getFeatureFlag.mockResolvedValue(false);

    enrollInAccountRecovery = jest.fn().mockResolvedValue(undefined);
    const sdkClient = {
      take: jest.fn().mockReturnValue({
        value: {
          organization_users_management: () => ({
            enroll_in_account_recovery: enrollInAccountRecovery,
          }),
        },
        [Symbol.dispose]: jest.fn(),
      }),
    };
    sdkService.userClient$.mockReturnValue(of(sdkClient as any));

    userId = "userId" as UserId;
    userKey = new SymmetricCryptoKey(new Uint8Array(64)) as UserKey;

    sut = new DefaultSetInitialPasswordService(
      apiService,
      encryptService,
      i18nService,
      kdfConfigService,
      keyService,
      masterPasswordApiService,
      masterPasswordService,
      organizationApiService,
      organizationUserApiService,
      userDecryptionOptionsService,
      accountCryptographicStateService,
      ssoJitProvisionFinishService,
      unlockService,
      configService,
      sdkService,
    );
  });

  it("should instantiate", () => {
    expect(sut).not.toBeFalsy();
  });

  describe("setInitialPasswordTdeOffboarding()", () => {
    // Mock method parameters
    let credentials: SetInitialPasswordTdeOffboardingCredentials;

    // Mock method data
    let userKey: UserKey;
    let authenticationData: MasterPasswordAuthenticationData;
    let unlockData: MasterPasswordUnlockData;
    let request: UpdateTdeOffboardingPasswordRequest;

    beforeEach(() => {
      credentials = {
        newPassword: "new-Password",
        salt: "salt" as MasterPasswordSalt,
        kdfConfig: DEFAULT_KDF_CONFIG,
        newPasswordHint: "newPasswordHint",
      };

      userKey = makeSymmetricCryptoKey(64) as UserKey;

      authenticationData = {
        salt: credentials.salt,
        kdf: credentials.kdfConfig,
        masterPasswordAuthenticationHash:
          "masterPasswordAuthenticationHash" as MasterPasswordAuthenticationHash,
      };

      unlockData = {
        salt: credentials.salt,
        kdf: credentials.kdfConfig,
        masterKeyWrappedUserKey: "masterKeyWrappedUserKey" as MasterKeyWrappedUserKey,
      } as MasterPasswordUnlockData;

      request = new UpdateTdeOffboardingPasswordRequest(
        authenticationData,
        unlockData,
        credentials.newPasswordHint,
      );

      keyService.userKey$.mockReturnValue(of(userKey));
      masterPasswordService.makeMasterPasswordAuthenticationData.mockResolvedValue(
        authenticationData,
      );
      masterPasswordService.makeMasterPasswordUnlockData.mockResolvedValue(unlockData);
    });

    describe("general error handling", () => {
      ["newPassword", "salt"].forEach((key) => {
        it(`should throw if ${key} is an empty string (falsy) on the SetInitialPasswordTdeOffboardingCredentials object`, async () => {
          // Arrange
          const invalidCredentials: SetInitialPasswordTdeOffboardingCredentials = {
            ...credentials,
            [key]: "",
          };

          // Act
          const promise = sut.setInitialPasswordTdeOffboarding(invalidCredentials, userId);

          // Assert
          await expect(promise).rejects.toThrow(`${key} is falsy. Could not set initial password.`);
        });
      });

      ["kdfConfig", "newPasswordHint"].forEach((key) => {
        it(`should throw if ${key} is null/undefined on the SetInitialPasswordTdeOffboardingCredentials object`, async () => {
          // Arrange
          const invalidCredentials: SetInitialPasswordTdeOffboardingCredentials = {
            ...credentials,
            [key]: null,
          };

          // Act
          const promise = sut.setInitialPasswordTdeOffboarding(invalidCredentials, userId);

          // Assert
          await expect(promise).rejects.toThrow(
            `${key} is null or undefined. Could not set initial password.`,
          );
        });
      });

      it(`should throw if the userId was not passed in`, async () => {
        // Arrange
        userId = null as unknown as UserId;

        // Act
        const promise = sut.setInitialPasswordTdeOffboarding(credentials, userId);

        // Assert
        await expect(promise).rejects.toThrow("userId not found. Could not set password.");
      });

      it(`should throw if the userKey was not found`, async () => {
        // Arrange
        keyService.userKey$.mockReturnValue(of(null));

        // Act
        const promise = sut.setInitialPasswordTdeOffboarding(credentials, userId);

        // Assert
        await expect(promise).rejects.toThrow("userKey not found. Could not set password.");
      });
    });

    it("should call makeMasterPasswordAuthenticationData and makeMasterPasswordUnlockData with the correct parameters", async () => {
      // Act
      await sut.setInitialPasswordTdeOffboarding(credentials, userId);

      // Assert
      expect(masterPasswordService.makeMasterPasswordAuthenticationData).toHaveBeenCalledWith(
        credentials.newPassword,
        credentials.kdfConfig,
        credentials.salt,
      );

      expect(masterPasswordService.makeMasterPasswordUnlockData).toHaveBeenCalledWith(
        credentials.newPassword,
        credentials.kdfConfig,
        credentials.salt,
        userKey,
      );
    });

    it("should call the API method to set a master password", async () => {
      // Act
      await sut.setInitialPasswordTdeOffboarding(credentials, userId);

      // Assert
      expect(masterPasswordApiService.putUpdateTdeOffboardingPassword).toHaveBeenCalledTimes(1);
      expect(masterPasswordApiService.putUpdateTdeOffboardingPassword).toHaveBeenCalledWith(
        request,
      );
    });

    it("should set the ForceSetPasswordReason to None", async () => {
      // Act
      await sut.setInitialPasswordTdeOffboarding(credentials, userId);

      // Assert
      expect(masterPasswordService.setForceSetPasswordReason).toHaveBeenCalledWith(
        ForceSetPasswordReason.None,
        userId,
      );
    });
  });

  describe("initializePasswordJitPasswordUserV2Encryption()", () => {
    const userId = "d4e2e3a1-1b5e-4c3b-8d7a-9f8e7d6c5b4a" as UserId;
    const orgId = "a1b2c3d4-e5f6-4a5b-8c9d-0e1f2a3b4c5d" as OrganizationId;

    const credentials: InitializeJitPasswordCredentials = {
      newPasswordHint: "test-hint",
      orgSsoIdentifier: "org-sso-id",
      orgId: orgId,
      resetPasswordAutoEnroll: false,
      newPassword: "Test@Password123!",
      salt: "user@example.com" as unknown as MasterPasswordSalt,
    };

    const orgKeys: OrganizationKeysResponse = {
      publicKey: "org-public-key-base64",
      privateKey: "org-private-key-encrypted",
    } as OrganizationKeysResponse;

    const sdkRegistrationResult: JitMasterPasswordRegistrationResponse = {
      account_cryptographic_state: {
        V2: {
          private_key: makeEncString().encryptedString!,
          signed_public_key: "test-signed-public-key" as SignedPublicKey,
          signing_key: makeEncString().encryptedString!,
          security_state: "test-security-state",
        },
      },
      master_password_unlock: {
        kdf: {
          pBKDF2: {
            iterations: 600000,
          },
        },
        masterKeyWrappedUserKey: makeEncString().encryptedString!,
        salt: "user@example.com" as unknown as MasterPasswordSalt,
      },
      user_key: makeSymmetricCryptoKey(64).keyB64,
    };

    beforeEach(() => {
      jest.clearAllMocks();

      organizationApiService.getKeys.mockResolvedValue(orgKeys);
      ssoJitProvisionFinishService.finishPassword.mockResolvedValue({
        registration: sdkRegistrationResult,
        organizationInviteAccepted: true,
      });

      const mockUserDecryptionOpts = new UserDecryptionOptions({ hasMasterPassword: false });
      userDecryptionOptionsService.userDecryptionOptionsById$.mockReturnValue(
        of(mockUserDecryptionOpts),
      );
    });

    it("should successfully initialize JIT password user", async () => {
      await sut.initializePasswordJitPasswordUserV2Encryption(credentials, userId);

      expect(organizationApiService.getKeys).toHaveBeenCalledWith(credentials.orgId);

      expect(ssoJitProvisionFinishService.finishPassword).toHaveBeenCalledWith({
        userId,
        orgId: credentials.orgId,
        orgPublicKey: orgKeys.publicKey,
        orgSsoIdentifier: credentials.orgSsoIdentifier,
        newPassword: credentials.newPassword,
        newPasswordHint: credentials.newPasswordHint,
        salt: credentials.salt,
        resetPasswordAutoEnroll: credentials.resetPasswordAutoEnroll,
      });

      expect(accountCryptographicStateService.setAccountCryptographicState).toHaveBeenCalledWith(
        sdkRegistrationResult.account_cryptographic_state,
        userId,
      );

      expect(masterPasswordService.setForceSetPasswordReason).toHaveBeenCalledWith(
        ForceSetPasswordReason.None,
        userId,
      );

      expect(masterPasswordService.setMasterPasswordUnlockData).toHaveBeenCalledWith(
        MasterPasswordUnlockData.fromSdk(sdkRegistrationResult.master_password_unlock),
        userId,
      );

      expect(unlockService.unlockWithDecryptedUserKey).toHaveBeenCalledWith(
        userId,
        SymmetricCryptoKey.fromString(sdkRegistrationResult.user_key) as UserKey,
      );

      // Verify legacy state updates below
      expect(userDecryptionOptionsService.userDecryptionOptionsById$).toHaveBeenCalledWith(userId);
      expect(userDecryptionOptionsService.setUserDecryptionOptionsById).toHaveBeenCalledWith(
        userId,
        expect.objectContaining({ hasMasterPassword: true }),
      );

      expect(kdfConfigService.setKdfConfig).toHaveBeenCalledWith(
        userId,
        fromSdkKdfConfig(sdkRegistrationResult.master_password_unlock.kdf),
      );
    });

    describe("input validation", () => {
      it.each([
        "newPasswordHint",
        "orgSsoIdentifier",
        "orgId",
        "resetPasswordAutoEnroll",
        "newPassword",
        "salt",
      ])("should throw error when %s is null", async (field) => {
        const invalidCredentials = {
          ...credentials,
          [field]: null,
        } as unknown as InitializeJitPasswordCredentials;

        const promise = sut.initializePasswordJitPasswordUserV2Encryption(
          invalidCredentials,
          userId,
        );

        await expect(promise).rejects.toThrow(`${field} is required.`);

        expect(organizationApiService.getKeys).not.toHaveBeenCalled();
        expect(ssoJitProvisionFinishService.finishPassword).not.toHaveBeenCalled();
      });

      it("should throw error when userId is null", async () => {
        const nullUserId = null as unknown as UserId;

        const promise = sut.initializePasswordJitPasswordUserV2Encryption(credentials, nullUserId);

        await expect(promise).rejects.toThrow("User ID is required.");
        expect(organizationApiService.getKeys).not.toHaveBeenCalled();
      });
    });

    describe("organization API error handling", () => {
      it("should throw when organizationApiService.getKeys returns null", async () => {
        organizationApiService.getKeys.mockResolvedValue(
          null as unknown as OrganizationKeysResponse,
        );

        const promise = sut.initializePasswordJitPasswordUserV2Encryption(credentials, userId);

        await expect(promise).rejects.toThrow("Organization keys response is null.");
        expect(organizationApiService.getKeys).toHaveBeenCalledWith(credentials.orgId);
        expect(ssoJitProvisionFinishService.finishPassword).not.toHaveBeenCalled();
      });

      it("should throw when organizationApiService.getKeys rejects", async () => {
        const apiError = new Error("API network error");
        organizationApiService.getKeys.mockRejectedValue(apiError);

        const promise = sut.initializePasswordJitPasswordUserV2Encryption(credentials, userId);

        await expect(promise).rejects.toThrow("API network error");
        expect(ssoJitProvisionFinishService.finishPassword).not.toHaveBeenCalled();
      });
    });

    it.each([true, false])(
      "should return organizationInviteAccepted (%s) from finishPassword",
      async (organizationInviteAccepted) => {
        ssoJitProvisionFinishService.finishPassword.mockResolvedValue({
          registration: sdkRegistrationResult,
          organizationInviteAccepted,
        });

        const result = await sut.initializePasswordJitPasswordUserV2Encryption(credentials, userId);

        expect(result).toBe(organizationInviteAccepted);
      },
    );

    describe("finish service error handling", () => {
      it("should throw and not write state when finishPassword fails", async () => {
        const sdkError = new Error("SDK crypto operation failed");

        ssoJitProvisionFinishService.finishPassword.mockRejectedValue(sdkError);

        const promise = sut.initializePasswordJitPasswordUserV2Encryption(credentials, userId);

        await expect(promise).rejects.toThrow("SDK crypto operation failed");
        expect(
          accountCryptographicStateService.setAccountCryptographicState,
        ).not.toHaveBeenCalled();
        expect(masterPasswordService.setForceSetPasswordReason).not.toHaveBeenCalled();
        expect(unlockService.unlockWithDecryptedUserKey).not.toHaveBeenCalled();
      });
    });

    it("should throw when account_cryptographic_state is not V2", async () => {
      const invalidResult = {
        ...sdkRegistrationResult,
        account_cryptographic_state: { V1: {} } as unknown as WrappedAccountCryptographicState,
      };

      ssoJitProvisionFinishService.finishPassword.mockResolvedValue({
        registration: invalidResult,
        organizationInviteAccepted: true,
      });

      const promise = sut.initializePasswordJitPasswordUserV2Encryption(credentials, userId);

      await expect(promise).rejects.toThrow("Unexpected V2 account cryptographic state");
    });
  });

  describe("setInitialPasswordTdeUserWithPermission()", () => {
    // Mock method parameters
    let credentials: SetInitialPasswordTdeUserWithPermissionCredentials;

    // Mock method data
    let authenticationData: MasterPasswordAuthenticationData;
    let unlockData: MasterPasswordUnlockData;
    let setPasswordRequest: SetPasswordRequest;
    let userDecryptionOptions: UserDecryptionOptions;

    beforeEach(() => {
      // Mock method parameters
      credentials = {
        newPassword: "newPassword123!",
        salt: "user@example.com" as MasterPasswordSalt,
        kdfConfig: DEFAULT_KDF_CONFIG,
        newPasswordHint: "newPasswordHint",
        orgSsoIdentifier: "orgSsoIdentifier",
        orgId: "orgId" as OrganizationId,
        resetPasswordAutoEnroll: false,
      };

      // Mock method data
      userKey = makeSymmetricCryptoKey(64) as UserKey;
      keyService.userKey$.mockReturnValue(of(userKey));

      authenticationData = {
        salt: credentials.salt,
        kdf: credentials.kdfConfig,
        masterPasswordAuthenticationHash:
          "masterPasswordAuthenticationHash" as MasterPasswordAuthenticationHash,
      };
      masterPasswordService.makeMasterPasswordAuthenticationData.mockResolvedValue(
        authenticationData,
      );

      unlockData = {
        salt: credentials.salt,
        kdf: credentials.kdfConfig,
        masterKeyWrappedUserKey: "masterKeyWrappedUserKey" as MasterKeyWrappedUserKey,
      } as MasterPasswordUnlockData;
      masterPasswordService.makeMasterPasswordUnlockData.mockResolvedValue(unlockData);

      setPasswordRequest = SetPasswordRequest.newConstructor(
        authenticationData,
        unlockData,
        credentials.newPasswordHint,
        credentials.orgSsoIdentifier,
        null, // no KeysRequest for TDE user because they already have a key pair
      );

      userDecryptionOptions = new UserDecryptionOptions({ hasMasterPassword: false });
      userDecryptionOptionsService.userDecryptionOptionsById$.mockReturnValue(
        of(userDecryptionOptions),
      );
    });

    describe("general error handling", () => {
      ["newPassword", "salt", "orgSsoIdentifier", "orgId"].forEach((key) => {
        it(`should throw if ${key} is an empty string (falsy) on the SetInitialPasswordTdeUserWithPermissionCredentials object`, async () => {
          // Arrange
          const invalidCredentials: SetInitialPasswordTdeUserWithPermissionCredentials = {
            ...credentials,
            [key]: "",
          };

          // Act
          const promise = sut.setInitialPasswordTdeUserWithPermission(invalidCredentials, userId);

          // Assert
          await expect(promise).rejects.toThrow(
            `${key} is falsy. Could not set initial password for TDE user with Manage Account Recovery permission.`,
          );
        });
      });

      ["kdfConfig", "newPasswordHint", "resetPasswordAutoEnroll"].forEach((key) => {
        it(`should throw if ${key} is null on the SetInitialPasswordTdeUserWithPermissionCredentials object`, async () => {
          // Arrange
          const invalidCredentials: SetInitialPasswordTdeUserWithPermissionCredentials = {
            ...credentials,
            [key]: null,
          };

          // Act
          const promise = sut.setInitialPasswordTdeUserWithPermission(invalidCredentials, userId);

          // Assert
          await expect(promise).rejects.toThrow(
            `${key} is null or undefined. Could not set initial password for TDE user with Manage Account Recovery permission.`,
          );
        });
      });

      it("should throw if userId is not given", async () => {
        // Arrange
        userId = null as unknown as UserId;

        // Act
        const promise = sut.setInitialPasswordTdeUserWithPermission(credentials, userId);

        // Assert
        await expect(promise).rejects.toThrow(
          "userId is falsy. Could not set initial password for TDE user with Manage Account Recovery permission.",
        );
      });
    });

    it("should throw if the userKey is not found", async () => {
      // Arrange
      keyService.userKey$.mockReturnValue(of(null));

      // Act
      const promise = sut.setInitialPasswordTdeUserWithPermission(credentials, userId);

      // Assert
      await expect(promise).rejects.toThrow("userKey not found.");
    });

    it("should call makeMasterPasswordAuthenticationData and makeMasterPasswordUnlockData with the correct parameters", async () => {
      // Act
      await sut.setInitialPasswordTdeUserWithPermission(credentials, userId);

      // Assert
      expect(masterPasswordService.makeMasterPasswordAuthenticationData).toHaveBeenCalledWith(
        credentials.newPassword,
        credentials.kdfConfig,
        credentials.salt,
      );

      expect(masterPasswordService.makeMasterPasswordUnlockData).toHaveBeenCalledWith(
        credentials.newPassword,
        credentials.kdfConfig,
        credentials.salt,
        userKey,
      );
    });

    it("should call the API method to set a master password", async () => {
      // Act
      await sut.setInitialPasswordTdeUserWithPermission(credentials, userId);

      // Assert
      expect(masterPasswordApiService.setPassword).toHaveBeenCalledTimes(1);
      expect(masterPasswordApiService.setPassword).toHaveBeenCalledWith(setPasswordRequest);
    });

    describe("given the initial password has been successfully set", () => {
      it("should clear the ForceSetPasswordReason by setting it to None", async () => {
        // Act
        await sut.setInitialPasswordTdeUserWithPermission(credentials, userId);

        // Assert
        expect(masterPasswordService.setForceSetPasswordReason).toHaveBeenCalledWith(
          ForceSetPasswordReason.None,
          userId,
        );
      });

      it("should set MasterPasswordUnlockData to state", async () => {
        // Act
        await sut.setInitialPasswordTdeUserWithPermission(credentials, userId);

        // Assert
        expect(masterPasswordService.setMasterPasswordUnlockData).toHaveBeenCalledWith(
          unlockData,
          userId,
        );
      });

      it("should update legacy state", async () => {
        // Act
        await sut.setInitialPasswordTdeUserWithPermission(credentials, userId);

        // Assert
        expect(userDecryptionOptionsService.setUserDecryptionOptionsById).toHaveBeenCalledWith(
          userId,
          expect.objectContaining({ hasMasterPassword: true }),
        );
        expect(kdfConfigService.setKdfConfig).toHaveBeenCalledWith(userId, credentials.kdfConfig);
      });

      describe("given resetPasswordAutoEnroll is false", () => {
        it("should NOT handle reset password (account recovery) auto enroll", async () => {
          // Act
          await sut.setInitialPasswordTdeUserWithPermission(credentials, userId);

          // Assert
          expect(
            organizationUserApiService.putOrganizationUserResetPasswordEnrollment,
          ).not.toHaveBeenCalled();
        });
      });

      describe("given resetPasswordAutoEnroll is true", () => {
        let organizationKeys: OrganizationKeysResponse;
        let orgPublicKeyEncryptedUserKey: EncString;
        let enrollmentRequest: OrganizationUserResetPasswordEnrollmentRequest;

        beforeEach(() => {
          credentials.resetPasswordAutoEnroll = true;

          organizationKeys = {
            privateKey: "orgPrivateKey",
            publicKey: "orgPublicKey",
          } as OrganizationKeysResponse;
          organizationApiService.getKeys.mockResolvedValue(organizationKeys);

          orgPublicKeyEncryptedUserKey = new EncString("orgPublicKeyEncryptedUserKey");
          encryptService.encapsulateKeyUnsigned.mockResolvedValue(orgPublicKeyEncryptedUserKey);

          enrollmentRequest = new OrganizationUserResetPasswordEnrollmentRequest();
          enrollmentRequest.masterPasswordHash =
            authenticationData.masterPasswordAuthenticationHash;
          enrollmentRequest.resetPasswordKey = orgPublicKeyEncryptedUserKey.encryptedString!;
        });

        it("should throw if organization keys are not found", async () => {
          // Arrange
          organizationApiService.getKeys.mockResolvedValue(
            null as unknown as OrganizationKeysResponse,
          );

          // Act
          const promise = sut.setInitialPasswordTdeUserWithPermission(credentials, userId);

          // Assert
          await expect(promise).rejects.toThrow(
            "Organization keys response is null. Could not handle reset password auto enroll.",
          );
        });

        it("should throw if orgPublicKeyEncryptedUserKey is not found", async () => {
          // Arrange
          encryptService.encapsulateKeyUnsigned.mockResolvedValue(null as unknown as EncString);

          // Act
          const promise = sut.setInitialPasswordTdeUserWithPermission(credentials, userId);

          // Assert
          await expect(promise).rejects.toThrow(
            "orgPublicKeyEncryptedUserKey not found. Could not handle reset password auto enroll.",
          );
        });

        it("should throw if orgPublicKeyEncryptedUserKey.encryptedString is not found", async () => {
          // Arrange
          orgPublicKeyEncryptedUserKey.encryptedString = null as unknown as any;

          // Act
          const promise = sut.setInitialPasswordTdeUserWithPermission(credentials, userId);

          // Assert
          await expect(promise).rejects.toThrow(
            "orgPublicKeyEncryptedUserKey not found. Could not handle reset password auto enroll.",
          );
        });

        it("should call the API method to handle reset password (account recovery) auto enroll", async () => {
          // Act
          await sut.setInitialPasswordTdeUserWithPermission(credentials, userId);

          // Assert
          expect(
            organizationUserApiService.putOrganizationUserResetPasswordEnrollment,
          ).toHaveBeenCalledTimes(1);
          expect(
            organizationUserApiService.putOrganizationUserResetPasswordEnrollment,
          ).toHaveBeenCalledWith(credentials.orgId, userId, enrollmentRequest);
        });

        describe("given the AccountRecoverySdk feature flag is OFF", () => {
          beforeEach(() => {
            // Returns true for every OTHER flag, so a gate that reads the wrong flag fails here
            // rather than passing silently.
            configService.getFeatureFlag.mockImplementation(
              async (flag) => flag !== FeatureFlag.AccountRecoverySdk,
            );
          });

          it("should NOT call the SDK", async () => {
            // Act
            await sut.setInitialPasswordTdeUserWithPermission(credentials, userId);

            // Assert
            expect(sdkService.userClient$).not.toHaveBeenCalled();
            expect(enrollInAccountRecovery).not.toHaveBeenCalled();
          });

          it("should still enroll through the existing API path", async () => {
            // Act
            await sut.setInitialPasswordTdeUserWithPermission(credentials, userId);

            // Assert
            expect(
              organizationUserApiService.putOrganizationUserResetPasswordEnrollment,
            ).toHaveBeenCalledTimes(1);
          });
        });

        describe("given the AccountRecoverySdk feature flag is ON", () => {
          beforeEach(() => {
            configService.getFeatureFlag.mockImplementation(
              async (flag) => flag === FeatureFlag.AccountRecoverySdk,
            );

            // The SDK path parses the org id as a UUID, so this describe needs a real one.
            // The flag-off path never parses it, hence the placeholder used elsewhere.
            credentials.orgId = "a1b2c3d4-e5f6-4a5b-8c9d-0e1f2a3b4c5d" as OrganizationId;
          });

          it("should enroll through the SDK for the signed-in user", async () => {
            // Act
            await sut.setInitialPasswordTdeUserWithPermission(credentials, userId);

            // Assert
            expect(sdkService.userClient$).toHaveBeenCalledWith(userId);
            expect(enrollInAccountRecovery).toHaveBeenCalledTimes(1);
          });

          it("should pass the org id, the PLAINTEXT master password, and untrusted trust", async () => {
            // Act
            await sut.setInitialPasswordTdeUserWithPermission(credentials, userId);

            // Assert
            // The SDK derives the authentication hash itself, so it must receive the plaintext
            // password rather than the already-derived hash the flag-off path posts.
            expect(enrollInAccountRecovery).toHaveBeenCalledWith(
              credentials.orgId,
              { masterPassword: credentials.newPassword },
              "untrusted",
            );
          });

          it("should NOT use the pre-SDK encryption or API path", async () => {
            // Act
            await sut.setInitialPasswordTdeUserWithPermission(credentials, userId);

            // Assert
            expect(organizationApiService.getKeys).not.toHaveBeenCalled();
            expect(encryptService.encapsulateKeyUnsigned).not.toHaveBeenCalled();
            expect(
              organizationUserApiService.putOrganizationUserResetPasswordEnrollment,
            ).not.toHaveBeenCalled();
          });

          it("should propagate an SDK enrollment failure", async () => {
            // Arrange
            enrollInAccountRecovery.mockRejectedValue(new Error("sdk enrollment failed"));

            // Act
            const promise = sut.setInitialPasswordTdeUserWithPermission(credentials, userId);

            // Assert
            await expect(promise).rejects.toThrow("sdk enrollment failed");
          });
        });
      });
    });
  });
});
