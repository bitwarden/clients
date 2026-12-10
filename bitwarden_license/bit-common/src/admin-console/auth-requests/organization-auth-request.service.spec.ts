import { MockProxy, mock } from "jest-mock-extended";
import { of } from "rxjs";

import {
  OrganizationUserApiService,
  OrganizationUserResetPasswordDetailsResponse,
} from "@bitwarden/admin-console/common";
import { ListResponse } from "@bitwarden/common/models/response/list.response";
import { SdkLoadService } from "@bitwarden/common/platform/abstractions/sdk/sdk-load.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { newGuid } from "@bitwarden/guid";
import { KeyService } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import {
  EncryptService,
  EncryptServiceImplementation,
  EncString,
  LegacyCompatKeyService,
  SymmetricCryptoKey,
} from "@bitwarden/legacy-crypto";
import { LogService } from "@bitwarden/logging";
import {
  PublicKeyEncryptionAlgorithm,
  PureCrypto,
  UnsignedSharedKeyNamespace,
} from "@bitwarden/sdk-internal";
import { UserId } from "@bitwarden/user-core";

import { OrganizationAuthRequestApiService } from "./organization-auth-request-api.service";
import { OrganizationAuthRequestUpdateRequest } from "./organization-auth-request-update.request";
import { OrganizationAuthRequestService } from "./organization-auth-request.service";
import { PendingAuthRequestView } from "./pending-auth-request.view";

import {
  FakeAccountService,
  mockAccountServiceWith,
} from "@bitwarden/common/../spec/fake-account-service";

describe("OrganizationAuthRequestService", () => {
  let organizationAuthRequestApiService: MockProxy<OrganizationAuthRequestApiService>;
  let keyService: MockProxy<KeyService>;
  let legacyCompatKeyService: MockProxy<LegacyCompatKeyService>;
  let encryptService: MockProxy<EncryptService>;
  let organizationUserApiService: MockProxy<OrganizationUserApiService>;
  let organizationAuthRequestService: OrganizationAuthRequestService;
  const mockUserId = newGuid() as UserId;
  let accountService: FakeAccountService;

  beforeEach(() => {
    organizationAuthRequestApiService = mock<OrganizationAuthRequestApiService>();
    keyService = mock<KeyService>();
    legacyCompatKeyService = mock<LegacyCompatKeyService>();
    encryptService = mock<EncryptService>();
    organizationUserApiService = mock<OrganizationUserApiService>();
    accountService = mockAccountServiceWith(mockUserId);

    organizationAuthRequestService = new OrganizationAuthRequestService(
      organizationAuthRequestApiService,
      keyService,
      legacyCompatKeyService,
      encryptService,
      organizationUserApiService,
      accountService,
    );
  });

  afterEach(() => {
    jest.resetAllMocks();
  });

  describe("listPendingRequests", () => {
    it("should return a list of pending auth requests", async () => {
      jest.spyOn(organizationAuthRequestApiService, "listPendingRequests");

      const organizationId = "organizationId";

      const pendingAuthRequest = new PendingAuthRequestView();
      pendingAuthRequest.id = "requestId1";
      pendingAuthRequest.userId = "userId1";
      pendingAuthRequest.organizationUserId = "userId1";
      pendingAuthRequest.email = "email1";
      pendingAuthRequest.publicKey = "publicKey1";
      pendingAuthRequest.requestDeviceIdentifier = "requestDeviceIdentifier1";
      pendingAuthRequest.requestDeviceType = "requestDeviceType1";
      pendingAuthRequest.requestIpAddress = "requestIpAddress1";
      pendingAuthRequest.creationDate = new Date();
      const mockPendingAuthRequests = [pendingAuthRequest];
      organizationAuthRequestApiService.listPendingRequests
        .calledWith(organizationId)
        .mockResolvedValue(mockPendingAuthRequests);

      const result = await organizationAuthRequestService.listPendingRequests(organizationId);

      expect(result).toHaveLength(1);
      expect(result).toEqual(mockPendingAuthRequests);
      expect(organizationAuthRequestApiService.listPendingRequests).toHaveBeenCalledWith(
        organizationId,
      );
    });

    it("should return an empty list", async () => {
      jest.spyOn(organizationAuthRequestApiService, "listPendingRequests");

      const invalidOrganizationId = "invalidOrganizationId";
      const result =
        await organizationAuthRequestService.listPendingRequests("invalidOrganizationId");

      expect(result).toBeUndefined();
      expect(organizationAuthRequestApiService.listPendingRequests).toHaveBeenCalledWith(
        invalidOrganizationId,
      );
    });
  });

  describe("listPendingRequestsWithDetails", () => {
    it("should retrieve the fingerprint phrase for each request and return the new result", async () => {
      jest.spyOn(organizationAuthRequestApiService, "listPendingRequests");

      const organizationId = "organizationId";

      const pendingAuthRequest = new PendingAuthRequestView();
      pendingAuthRequest.id = "requestId1";
      pendingAuthRequest.userId = "userId1";
      pendingAuthRequest.organizationUserId = "userId1";
      pendingAuthRequest.email = "email1";
      pendingAuthRequest.publicKey = "publicKey1";
      pendingAuthRequest.requestDeviceIdentifier = "requestDeviceIdentifier1";
      pendingAuthRequest.requestDeviceType = "requestDeviceType1";
      pendingAuthRequest.requestIpAddress = "requestIpAddress1";
      pendingAuthRequest.creationDate = new Date();
      const mockPendingAuthRequests = [pendingAuthRequest];
      organizationAuthRequestApiService.listPendingRequests
        .calledWith(organizationId)
        .mockResolvedValue(mockPendingAuthRequests);

      const fingerprintPhrase = ["fingerprint", "phrase"];
      legacyCompatKeyService.getFingerprint
        .calledWith(pendingAuthRequest.email, expect.any(Uint8Array))
        .mockResolvedValue(fingerprintPhrase);

      const result =
        await organizationAuthRequestService.listPendingRequestsWithFingerprint(organizationId);

      expect(result).toHaveLength(1);
      expect(result).toEqual([
        { ...pendingAuthRequest, fingerprintPhrase: fingerprintPhrase.join("-") },
      ]);
      expect(organizationAuthRequestApiService.listPendingRequests).toHaveBeenCalledWith(
        organizationId,
      );
    });

    it("should return empty list if no results and not call keyService", async () => {
      jest.spyOn(organizationAuthRequestApiService, "listPendingRequests");

      const organizationId = "organizationId";

      organizationAuthRequestApiService.listPendingRequests
        .calledWith(organizationId)
        .mockResolvedValue([]);

      const result =
        await organizationAuthRequestService.listPendingRequestsWithFingerprint(organizationId);

      expect(result).toHaveLength(0);
      expect(legacyCompatKeyService.getFingerprint).not.toHaveBeenCalled();
      expect(organizationAuthRequestApiService.listPendingRequests).toHaveBeenCalledWith(
        organizationId,
      );
    });
  });

  describe("denyPendingRequests", () => {
    it("should deny the specified pending auth requests", async () => {
      jest.spyOn(organizationAuthRequestApiService, "denyPendingRequests");

      await organizationAuthRequestService.denyPendingRequests(
        "organizationId",
        "requestId1",
        "requestId2",
      );

      expect(organizationAuthRequestApiService.denyPendingRequests).toHaveBeenCalledWith(
        "organizationId",
        "requestId1",
        "requestId2",
      );
    });
  });

  describe("approvePendingRequests", () => {
    it("should approve the specified pending auth requests", async () => {
      jest.spyOn(organizationAuthRequestApiService, "bulkUpdatePendingRequests");
      jest.spyOn(keyService, "orgKeys$").mockReturnValue(of({ key: "fake-key" }));

      const organizationId = "organizationId";

      const organizationUserResetPasswordDetailsResponse = new ListResponse(
        {
          Data: [
            {
              organizationUserId: "organizationUserId1",
              resetPasswordKey: "resetPasswordKey",
              encryptedPrivateKey: "encryptedPrivateKey",
            },
          ],
        },
        OrganizationUserResetPasswordDetailsResponse,
      );

      organizationUserApiService.getManyOrganizationUserAccountRecoveryDetails.mockResolvedValueOnce(
        organizationUserResetPasswordDetailsResponse,
      );

      const encryptedUserKey = new EncString("encryptedUserKey");
      encryptService.decapsulateKeyUnsigned.mockResolvedValue(
        new SymmetricCryptoKey(new Uint8Array(32)),
      );
      encryptService.encapsulateKeyUnsigned.mockResolvedValue(encryptedUserKey);

      const mockPendingAuthRequest = new PendingAuthRequestView();
      mockPendingAuthRequest.id = "requestId1";
      mockPendingAuthRequest.organizationUserId = "organizationUserId1";
      mockPendingAuthRequest.publicKey = "publicKey1";

      await organizationAuthRequestService.approvePendingRequests(organizationId, [
        mockPendingAuthRequest,
      ]);

      expect(organizationAuthRequestApiService.bulkUpdatePendingRequests).toHaveBeenCalledWith(
        organizationId,
        [
          new OrganizationAuthRequestUpdateRequest(
            "requestId1",
            true,
            encryptedUserKey.encryptedString,
          ),
        ],
      );
    });
  });

  describe("approvePendingRequest", () => {
    it("should approve the specified pending auth request", async () => {
      jest.spyOn(organizationAuthRequestApiService, "approvePendingRequest");
      jest.spyOn(keyService, "orgKeys$").mockReturnValue(of({ key: "fake-key" }));

      const organizationId = "organizationId";

      const organizationUserResetPasswordDetailsResponse =
        new OrganizationUserResetPasswordDetailsResponse({
          resetPasswordKey: "resetPasswordKey",
          encryptedPrivateKey: "encryptedPrivateKey",
        });

      organizationUserApiService.getOrganizationUserResetPasswordDetails.mockResolvedValue(
        organizationUserResetPasswordDetailsResponse,
      );

      const encryptedUserKey = new EncString("encryptedUserKey");
      encryptService.decapsulateKeyUnsigned.mockResolvedValue(
        new SymmetricCryptoKey(new Uint8Array(32)),
      );
      encryptService.encapsulateKeyUnsigned.mockResolvedValue(encryptedUserKey);

      const mockPendingAuthRequest = new PendingAuthRequestView();
      mockPendingAuthRequest.id = "requestId1";
      mockPendingAuthRequest.organizationUserId = "organizationUserId1";
      mockPendingAuthRequest.publicKey = "publicKey1";

      await organizationAuthRequestService.approvePendingRequest(
        organizationId,
        mockPendingAuthRequest,
      );

      expect(organizationAuthRequestApiService.approvePendingRequest).toHaveBeenCalledWith(
        organizationId,
        mockPendingAuthRequest.id,
        encryptedUserKey,
      );
    });
  });

  describe("approvePendingRequest with a composite ML-KEM device key", () => {
    it("shares the user key under the AuthRequest namespace", async () => {
      Object.defineProperty(SdkLoadService, "Ready", {
        value: Promise.resolve(),
        configurable: true,
      });
      const realEncryptService = new EncryptServiceImplementation(null, mock<LogService>(), false);
      organizationAuthRequestService = new OrganizationAuthRequestService(
        organizationAuthRequestApiService,
        keyService,
        legacyCompatKeyService,
        realEncryptService,
        organizationUserApiService,
        accountService,
      );
      const organizationId = "organizationId";

      // Organization key pair, with the user enrolled in account recovery
      const orgKey = SymmetricCryptoKey.fromSdk(PureCrypto.make_aes256_cbc_hmac_key());
      const orgPrivateKey = PureCrypto.make_public_key_encryption_private_key(
        PublicKeyEncryptionAlgorithm.RsaOaepSha1,
      );
      const orgPublicKey = PureCrypto.derive_public_key_encryption_public_key(orgPrivateKey);
      const userKey = new SymmetricCryptoKey(PureCrypto.make_user_key_aes256_cbc_hmac());
      const resetPasswordKey = await realEncryptService.encapsulateKeyUnsigned(
        userKey,
        orgPublicKey,
        UnsignedSharedKeyNamespace.AccountRecovery,
      );
      const encryptedOrgPrivateKey = await realEncryptService.encryptBytes(orgPrivateKey, orgKey);
      jest.spyOn(keyService, "orgKeys$").mockReturnValue(of({ [organizationId]: orgKey }));
      organizationUserApiService.getOrganizationUserResetPasswordDetails.mockResolvedValue(
        new OrganizationUserResetPasswordDetailsResponse({
          resetPasswordKey: resetPasswordKey.encryptedString,
          encryptedPrivateKey: encryptedOrgPrivateKey.encryptedString,
        }),
      );

      // Device requesting admin approval
      const devicePrivateKey = PureCrypto.make_public_key_encryption_private_key(
        PublicKeyEncryptionAlgorithm.MlKem1024EcdhP384,
      );
      const pendingAuthRequest = new PendingAuthRequestView();
      pendingAuthRequest.id = "requestId1";
      pendingAuthRequest.organizationUserId = "organizationUserId1";
      pendingAuthRequest.publicKey = Utils.fromBufferToB64(
        PureCrypto.derive_public_key_encryption_public_key(devicePrivateKey),
      );

      await organizationAuthRequestService.approvePendingRequest(
        organizationId,
        pendingAuthRequest,
      );

      const sharedKey: EncString =
        organizationAuthRequestApiService.approvePendingRequest.mock.calls[0][2];
      // Composite keys produce an unprefixed COSE_Encrypt.
      expect(sharedKey.encryptedString).not.toContain(".");
      const decapsulated = await realEncryptService.decapsulateKeyUnsigned(
        sharedKey,
        devicePrivateKey,
        UnsignedSharedKeyNamespace.AuthRequest,
      );
      expect(decapsulated.toEncoded()).toEqual(userKey.toEncoded());
      await expect(
        realEncryptService.decapsulateKeyUnsigned(
          sharedKey,
          devicePrivateKey,
          UnsignedSharedKeyNamespace.EmergencyAccess,
        ),
      ).rejects.toBeDefined();
    });
  });
});
