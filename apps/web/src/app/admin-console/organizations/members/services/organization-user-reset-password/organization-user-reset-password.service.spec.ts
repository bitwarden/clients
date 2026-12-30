import { mock, MockProxy } from "jest-mock-extended";

import {
  OrganizationUserApiService,
  OrganizationUserResetPasswordDetailsResponse,
} from "@bitwarden/admin-console/common";
import { OrganizationKeysResponse } from "@bitwarden/common/admin-console/models/response/organization-keys.response";
import { OrganizationApiService } from "@bitwarden/common/admin-console/services/organization/organization-api.service";
import { FakeMasterPasswordService } from "@bitwarden/common/key-management/master-password/services/fake-master-password.service";
import {
  MasterKeyWrappedUserKey,
  MasterPasswordAuthenticationHash,
  MasterPasswordSalt,
  MasterPasswordUnlockData,
} from "@bitwarden/common/key-management/master-password/types/master-password.types";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { MockSdkService } from "@bitwarden/common/platform/spec/mock-sdk.service";
import { FakeAccountService, mockAccountServiceWith } from "@bitwarden/common/spec";
import { OrganizationId, UserId } from "@bitwarden/common/types/guid";
import { UserKey } from "@bitwarden/common/types/key";
import { newGuid } from "@bitwarden/guid";
// eslint-disable-next-line no-restricted-imports
import {
  Argon2KdfConfig,
  CsprngArray,
  DEFAULT_KDF_CONFIG,
  EncryptionType,
  EncryptService,
  EncString,
  KdfType,
  SymmetricCryptoKey,
} from "@bitwarden/legacy-crypto";
import {
  AccountRecoveryAdministratorClient,
  UnsignedSharedKeyNamespace,
} from "@bitwarden/sdk-internal";

import {
  OrganizationUserResetPasswordService,
  RecoverAccountRequest,
} from "./organization-user-reset-password.service";

const mockUserKey = new SymmetricCryptoKey(new Uint8Array(64) as CsprngArray) as UserKey;
const mockPublicKeys = [Utils.fromUtf8ToArray("test-public-key")];

describe("OrganizationUserResetPasswordService", () => {
  let sut: OrganizationUserResetPasswordService;

  let encryptService: MockProxy<EncryptService>;
  let organizationUserApiService: MockProxy<OrganizationUserApiService>;
  let organizationApiService: MockProxy<OrganizationApiService>;
  let i18nService: MockProxy<I18nService>;
  const mockUserId = newGuid() as UserId;
  let accountService: FakeAccountService;
  let masterPasswordService: FakeMasterPasswordService;
  let sdkService: MockSdkService;

  beforeAll(() => {
    encryptService = mock<EncryptService>();
    organizationUserApiService = mock<OrganizationUserApiService>();
    organizationApiService = mock<OrganizationApiService>();
    i18nService = mock<I18nService>();
    accountService = mockAccountServiceWith(mockUserId);
    masterPasswordService = new FakeMasterPasswordService();
    sdkService = new MockSdkService();

    sut = new OrganizationUserResetPasswordService(
      encryptService,
      organizationUserApiService,
      organizationApiService,
      i18nService,
      accountService,
      masterPasswordService,
      sdkService,
    );
  });

  beforeEach(() => {
    organizationApiService.getKeys.mockResolvedValue(
      new OrganizationKeysResponse({
        privateKey: "privateKey",
        publicKey: "publicKey",
      }),
    );
  });

  afterEach(() => {
    jest.resetAllMocks();
  });

  it("should be created", () => {
    expect(sut).toBeTruthy();
  });

  describe("buildRecoveryKey", () => {
    const mockOrgId = "test-org-id";

    beforeEach(() => {
      organizationApiService.getKeys.mockResolvedValue(
        new OrganizationKeysResponse({
          privateKey: "test-private-key",
          publicKey: Utils.fromUtf8ToArray("test-public-key"),
        }),
      );

      encryptService.encapsulateKeyUnsigned.mockResolvedValue(
        new EncString(EncryptionType.Rsa2048_OaepSha1_B64, "mockEncryptedUserKey"),
      );
    });

    it("should return an encrypted user key", async () => {
      const encryptedString = await sut.buildRecoveryKey(mockOrgId, mockUserKey, mockPublicKeys);
      expect(encryptedString).toBeDefined();
    });

    it("should throw an error if the organization keys are null", async () => {
      organizationApiService.getKeys.mockResolvedValue(null as unknown as OrganizationKeysResponse);
      await expect(sut.buildRecoveryKey(mockOrgId, mockUserKey, mockPublicKeys)).rejects.toThrow();
    });

    it("should throw an error if the user key can't be found", async () => {
      await expect(
        sut.buildRecoveryKey(mockOrgId, null as unknown as UserKey, mockPublicKeys),
      ).rejects.toThrow();
    });

    it("should rsa encrypt the user key", async () => {
      await sut.buildRecoveryKey(mockOrgId, mockUserKey, mockPublicKeys);
      expect(encryptService.encapsulateKeyUnsigned).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        UnsignedSharedKeyNamespace.AccountRecovery,
      );
    });

    it("should throw an error if the public key is not trusted", async () => {
      await expect(
        sut.buildRecoveryKey(mockOrgId, mockUserKey, [new Uint8Array(64)]),
      ).rejects.toThrow();
    });
  });

  describe("recoverAccount", () => {
    const newMasterPassword = "new-master-password";
    const email = "user@example.com";
    const emailSalt = "email-salt" as MasterPasswordSalt;
    const orgUserId = "org-user-id";
    // The SDK takes the organization id as a UUID.
    const orgId = newGuid() as OrganizationId;
    const SERVER_SIDE_SALT = "server-side-salt" as MasterPasswordSalt;
    const encryptedPrivateKey = "2.encrypted-private-key";
    const resetPasswordKey = "4.reset-password-key";
    const v2UpgradeToken = {
      WrappedUserKey1: "7.wrapped-user-key-1",
      WrappedUserKey2: "2.wrapped-user-key-2",
    };
    const sdkAuthenticationHash = "sdk-authentication-hash" as MasterPasswordAuthenticationHash;
    const sdkWrappedUserKey = "sdk-wrapped-user-key" as MasterKeyWrappedUserKey;
    const resetPasswordDetails = {
      organizationUserId: orgUserId,
      kdf: DEFAULT_KDF_CONFIG.kdfType,
      kdfIterations: DEFAULT_KDF_CONFIG.iterations,
      resetPasswordKey,
      encryptedPrivateKey,
      masterPasswordSalt: SERVER_SIDE_SALT,
    };

    let accountRecoveryAdministrator: MockProxy<AccountRecoveryAdministratorClient>;

    beforeEach(() => {
      accountRecoveryAdministrator = mock<AccountRecoveryAdministratorClient>();
      accountRecoveryAdministrator.make_account_recovery_master_password.mockReturnValue({
        authenticationData: {
          salt: SERVER_SIDE_SALT,
          kdf: DEFAULT_KDF_CONFIG.toSdkConfig(),
          masterPasswordAuthenticationHash: sdkAuthenticationHash,
        },
        unlockData: {
          salt: SERVER_SIDE_SALT,
          kdf: DEFAULT_KDF_CONFIG.toSdkConfig(),
          masterKeyWrappedUserKey: sdkWrappedUserKey,
        },
      });
      const sdkClient = sdkService.simulate.userLogin(mockUserId);
      sdkClient.account_recovery_administrator.mockReturnValue(accountRecoveryAdministrator);

      masterPasswordService.mock.emailToSalt.mockReturnValue(emailSalt);
    });

    function mockResetPasswordDetails(details: Record<string, unknown> = {}) {
      organizationUserApiService.getOrganizationUserResetPasswordDetails.mockResolvedValue(
        new OrganizationUserResetPasswordDetailsResponse({ ...resetPasswordDetails, ...details }),
      );
    }

    async function recoverAccount(request: Partial<RecoverAccountRequest> = {}) {
      await sut.recoverAccount({
        organizationUserId: orgUserId,
        organizationId: orgId,
        resetMasterPassword: true,
        resetTwoFactor: false,
        newMasterPassword,
        email,
        ...request,
      });
    }

    describe("reset 2FA only", () => {
      it("should call putOrganizationUserRecoverAccount with resetTwoFactor: true and resetMasterPassword: false", async () => {
        await recoverAccount({ resetMasterPassword: false, resetTwoFactor: true });

        expect(organizationUserApiService.putOrganizationUserRecoverAccount).toHaveBeenCalledWith(
          orgId,
          orgUserId,
          expect.objectContaining({
            resetMasterPassword: false,
            resetTwoFactor: true,
            authenticationData: undefined,
            unlockData: undefined,
          }),
        );
      });

      it("should not fetch reset password details", async () => {
        await recoverAccount({ resetMasterPassword: false, resetTwoFactor: true });

        expect(
          organizationUserApiService.getOrganizationUserResetPasswordDetails,
        ).not.toHaveBeenCalled();
      });

      it("should not make master password data in the SDK", async () => {
        await recoverAccount({ resetMasterPassword: false, resetTwoFactor: true });

        expect(
          accountRecoveryAdministrator.make_account_recovery_master_password,
        ).not.toHaveBeenCalled();
      });
    });

    describe("reset master password", () => {
      it("should pass the account recovery details to the SDK", async () => {
        mockResetPasswordDetails();

        await recoverAccount();

        expect(
          accountRecoveryAdministrator.make_account_recovery_master_password,
        ).toHaveBeenCalledWith(orgId, {
          wrappedOrganizationPrivateKey: encryptedPrivateKey,
          accountRecoveryKey: resetPasswordKey,
          v2UpgradeToken: undefined,
          kdf: DEFAULT_KDF_CONFIG.toSdkConfig(),
          salt: SERVER_SIDE_SALT,
          newMasterPassword,
        });
      });

      it("should pass the upgrade token to the SDK when the server returns one", async () => {
        mockResetPasswordDetails({ v2UpgradeToken });

        await recoverAccount();

        expect(
          accountRecoveryAdministrator.make_account_recovery_master_password,
        ).toHaveBeenCalledWith(
          orgId,
          expect.objectContaining({
            v2UpgradeToken: {
              wrapped_user_key_1: v2UpgradeToken.WrappedUserKey1,
              wrapped_user_key_2: v2UpgradeToken.WrappedUserKey2,
            },
          }),
        );
      });

      it("should not derive the salt from the email when the server returns the salt", async () => {
        mockResetPasswordDetails();

        await recoverAccount();

        expect(masterPasswordService.mock.emailToSalt).not.toHaveBeenCalled();
      });

      it("should pass the salt derived from the email to the SDK when the server omits the salt", async () => {
        mockResetPasswordDetails({ masterPasswordSalt: undefined });

        await recoverAccount();

        expect(masterPasswordService.mock.emailToSalt).toHaveBeenCalledWith(email);
        expect(
          accountRecoveryAdministrator.make_account_recovery_master_password,
        ).toHaveBeenCalledWith(orgId, expect.objectContaining({ salt: emailSalt }));
      });

      it("should send the master password data from the SDK to the server", async () => {
        mockResetPasswordDetails();

        await recoverAccount();

        expect(organizationUserApiService.putOrganizationUserRecoverAccount).toHaveBeenCalledWith(
          orgId,
          orgUserId,
          expect.objectContaining({
            resetMasterPassword: true,
            resetTwoFactor: false,
            authenticationData: {
              salt: SERVER_SIDE_SALT,
              kdf: DEFAULT_KDF_CONFIG,
              masterPasswordAuthenticationHash: sdkAuthenticationHash,
            },
            unlockData: new MasterPasswordUnlockData(
              SERVER_SIDE_SALT,
              DEFAULT_KDF_CONFIG,
              sdkWrappedUserKey,
            ),
          }),
        );
      });

      it("should not call the server when the SDK fails", async () => {
        mockResetPasswordDetails();
        accountRecoveryAdministrator.make_account_recovery_master_password.mockImplementation(
          () => {
            throw new Error("The organization key is not available");
          },
        );

        await expect(recoverAccount()).rejects.toThrow("The organization key is not available");

        expect(organizationUserApiService.putOrganizationUserRecoverAccount).not.toHaveBeenCalled();
      });

      it("should throw if reset password details are null", async () => {
        organizationUserApiService.getOrganizationUserResetPasswordDetails.mockResolvedValue(
          null as unknown as OrganizationUserResetPasswordDetailsResponse,
        );

        await expect(recoverAccount()).rejects.toThrow();

        expect(
          accountRecoveryAdministrator.make_account_recovery_master_password,
        ).not.toHaveBeenCalled();
      });
    });

    describe("reset both master password and 2FA", () => {
      it("should call putOrganizationUserRecoverAccount with both flags true and password data", async () => {
        mockResetPasswordDetails();

        await recoverAccount({ resetTwoFactor: true });

        expect(organizationUserApiService.putOrganizationUserRecoverAccount).toHaveBeenCalledWith(
          orgId,
          orgUserId,
          expect.objectContaining({
            resetMasterPassword: true,
            resetTwoFactor: true,
            authenticationData: expect.objectContaining({
              masterPasswordAuthenticationHash: sdkAuthenticationHash,
            }),
            unlockData: expect.objectContaining({ masterKeyWrappedUserKey: sdkWrappedUserKey }),
          }),
        );
      });
    });

    describe("validation when resetMasterPassword is true", () => {
      it.each([undefined, "   "])(
        "should throw when newMasterPassword is %p",
        async (invalidNewMasterPassword) => {
          await expect(
            recoverAccount({ newMasterPassword: invalidNewMasterPassword }),
          ).rejects.toThrow();

          expect(i18nService.t).toHaveBeenCalledWith("resetPasswordNewPasswordRequired");
          expect(
            organizationUserApiService.getOrganizationUserResetPasswordDetails,
          ).not.toHaveBeenCalled();
        },
      );

      it.each([undefined, "   "])("should throw when email is %p", async (invalidEmail) => {
        await expect(recoverAccount({ email: invalidEmail })).rejects.toThrow();

        expect(i18nService.t).toHaveBeenCalledWith("emailRequired");
        expect(
          organizationUserApiService.getOrganizationUserResetPasswordDetails,
        ).not.toHaveBeenCalled();
      });
    });

    describe("KDF config", () => {
      it("should pass an Argon2 KDF config to the SDK when the response uses Argon2id", async () => {
        mockResetPasswordDetails({
          kdf: KdfType.Argon2id,
          kdfIterations: 3,
          kdfMemory: 64,
          kdfParallelism: 4,
        });

        await recoverAccount();

        expect(
          accountRecoveryAdministrator.make_account_recovery_master_password,
        ).toHaveBeenCalledWith(
          orgId,
          expect.objectContaining({ kdf: new Argon2KdfConfig(3, 64, 4).toSdkConfig() }),
        );
      });

      it.each([
        ["kdfMemory", { kdfParallelism: 4 }],
        ["kdfParallelism", { kdfMemory: 64 }],
      ])("should throw when Argon2id config is missing %s", async (_, argon2Details) => {
        mockResetPasswordDetails({ kdf: KdfType.Argon2id, kdfIterations: 3, ...argon2Details });

        await expect(recoverAccount()).rejects.toThrow("Invalid KDF configuration");
      });

      it("should throw when KDF type is unsupported", async () => {
        mockResetPasswordDetails({ kdf: 99 as unknown as KdfType, kdfIterations: 100000 });

        await expect(recoverAccount()).rejects.toThrow("Unsupported KDF type");
      });
    });
  });
});
