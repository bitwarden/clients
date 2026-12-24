import { DeepMockProxy, MockProxy, mock } from "jest-mock-extended";

import {
  OrganizationUserApiService,
  OrganizationUserResetPasswordDetailsResponse,
} from "@bitwarden/admin-console/common";
import { ListResponse } from "@bitwarden/common/models/response/list.response";
import { SdkLoadService } from "@bitwarden/common/platform/abstractions/sdk/sdk-load.service";
import { MockSdkService } from "@bitwarden/common/platform/spec/mock-sdk.service";
import { newGuid } from "@bitwarden/guid";
import {
  DeviceApprovalRequest,
  Fingerprint,
  OrganizationDeviceApprovalsClient,
  PureCrypto,
  UnsignedSharedKey,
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
  let organizationUserApiService: MockProxy<OrganizationUserApiService>;
  let organizationAuthRequestService: OrganizationAuthRequestService;
  const mockUserId = newGuid() as UserId;
  let accountService: FakeAccountService;
  let sdkService: MockSdkService;
  let deviceApprovalsClient: DeepMockProxy<OrganizationDeviceApprovalsClient>;

  const organizationId = newGuid();
  const encryptedUserKey = "4.encryptedUserKey" as UnsignedSharedKey;
  const wrappedUserKey1 = "2.wrappedUserKey1";
  const wrappedUserKey2 = "7.wrappedUserKey2";

  beforeEach(() => {
    organizationAuthRequestApiService = mock<OrganizationAuthRequestApiService>();
    Object.defineProperty(SdkLoadService, "Ready", {
      value: Promise.resolve(),
      configurable: true,
    });
    organizationUserApiService = mock<OrganizationUserApiService>();
    accountService = mockAccountServiceWith(mockUserId);
    sdkService = new MockSdkService();
    deviceApprovalsClient = sdkService.simulate
      .userLogin(mockUserId)
      .commercial.mockDeep()
      .device_approvals.mockDeep();
    deviceApprovalsClient.make_device_approval.mockReturnValue({ encryptedUserKey });

    organizationAuthRequestService = new OrganizationAuthRequestService(
      organizationAuthRequestApiService,
      organizationUserApiService,
      accountService,
      sdkService,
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

      const fingerprintPhrase = "fingerprint-phrase" as Fingerprint;
      jest.spyOn(PureCrypto, "calculate_fingerprint").mockReturnValue(fingerprintPhrase);

      const result =
        await organizationAuthRequestService.listPendingRequestsWithFingerprint(organizationId);

      expect(result).toHaveLength(1);
      expect(result).toEqual([{ ...pendingAuthRequest, fingerprintPhrase }]);
      expect(PureCrypto.calculate_fingerprint).toHaveBeenCalledWith(
        pendingAuthRequest.email,
        expect.any(Uint8Array),
      );
      expect(organizationAuthRequestApiService.listPendingRequests).toHaveBeenCalledWith(
        organizationId,
      );
    });

    it("lists a request with a malformed public key without a fingerprint phrase", async () => {
      const malformed = Object.assign(new PendingAuthRequestView(), {
        id: "malformed",
        email: "malformed@example.com",
        publicKey: "bWFsZm9ybWVk",
      });
      const valid = Object.assign(new PendingAuthRequestView(), {
        id: "valid",
        email: "valid@example.com",
        publicKey: "dmFsaWQ=",
      });
      organizationAuthRequestApiService.listPendingRequests.mockResolvedValue([malformed, valid]);
      jest.spyOn(PureCrypto, "calculate_fingerprint").mockImplementation((email) => {
        if (email === malformed.email) {
          throw new Error("The provided key is not the expected type");
        }
        return "fingerprint-phrase" as Fingerprint;
      });

      const result =
        await organizationAuthRequestService.listPendingRequestsWithFingerprint(organizationId);

      expect(result).toEqual([
        { ...malformed, fingerprintPhrase: "" },
        { ...valid, fingerprintPhrase: "fingerprint-phrase" },
      ]);
    });

    it("should return empty list if no results and not call keyService", async () => {
      jest.spyOn(organizationAuthRequestApiService, "listPendingRequests");
      jest.spyOn(PureCrypto, "calculate_fingerprint");

      const organizationId = "organizationId";

      organizationAuthRequestApiService.listPendingRequests
        .calledWith(organizationId)
        .mockResolvedValue([]);

      const result =
        await organizationAuthRequestService.listPendingRequestsWithFingerprint(organizationId);

      expect(result).toHaveLength(0);
      expect(PureCrypto.calculate_fingerprint).not.toHaveBeenCalled();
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
    const pendingAuthRequest = Object.assign(new PendingAuthRequestView(), {
      id: "requestId1",
      organizationUserId: "organizationUserId1",
      publicKey: "publicKey1",
    });

    it("approves the pending auth requests with the member's user key from the account recovery key", async () => {
      organizationUserApiService.getManyOrganizationUserAccountRecoveryDetails.mockResolvedValue(
        new ListResponse(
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
        ),
      );

      await organizationAuthRequestService.approvePendingRequests(organizationId, [
        pendingAuthRequest,
      ]);

      expect(deviceApprovalsClient.make_device_approval).toHaveBeenCalledWith(organizationId, {
        wrappedOrganizationPrivateKey: "encryptedPrivateKey",
        accountRecoveryKey: "resetPasswordKey",
        v2UpgradeToken: undefined,
        devicePublicKey: "publicKey1",
      } as DeviceApprovalRequest);
      expect(organizationAuthRequestApiService.bulkUpdatePendingRequests).toHaveBeenCalledWith(
        organizationId,
        [new OrganizationAuthRequestUpdateRequest("requestId1", true, encryptedUserKey)],
      );
    });

    it("approves the pending auth requests with the member's V2 user key from the V2 upgrade token", async () => {
      organizationUserApiService.getManyOrganizationUserAccountRecoveryDetails.mockResolvedValue(
        new ListResponse(
          {
            Data: [
              {
                organizationUserId: "organizationUserId1",
                resetPasswordKey: "resetPasswordKey",
                encryptedPrivateKey: "encryptedPrivateKey",
                v2UpgradeToken: { wrappedUserKey1, wrappedUserKey2 },
              },
            ],
          },
          OrganizationUserResetPasswordDetailsResponse,
        ),
      );

      await organizationAuthRequestService.approvePendingRequests(organizationId, [
        pendingAuthRequest,
      ]);

      expect(deviceApprovalsClient.make_device_approval).toHaveBeenCalledWith(organizationId, {
        wrappedOrganizationPrivateKey: "encryptedPrivateKey",
        accountRecoveryKey: "resetPasswordKey",
        v2UpgradeToken: {
          wrapped_user_key_1: wrappedUserKey1,
          wrapped_user_key_2: wrappedUserKey2,
        },
        devicePublicKey: "publicKey1",
      } as DeviceApprovalRequest);
      expect(organizationAuthRequestApiService.bulkUpdatePendingRequests).toHaveBeenCalledWith(
        organizationId,
        [new OrganizationAuthRequestUpdateRequest("requestId1", true, encryptedUserKey)],
      );
    });
  });

  describe("approvePendingRequest", () => {
    const pendingAuthRequest = Object.assign(new PendingAuthRequestView(), {
      id: "requestId1",
      organizationUserId: "organizationUserId1",
      publicKey: "publicKey1",
    });

    it("approves the pending auth request with the member's user key from the account recovery key", async () => {
      organizationUserApiService.getOrganizationUserResetPasswordDetails.mockResolvedValue(
        new OrganizationUserResetPasswordDetailsResponse({
          resetPasswordKey: "resetPasswordKey",
          encryptedPrivateKey: "encryptedPrivateKey",
        }),
      );

      await organizationAuthRequestService.approvePendingRequest(
        organizationId,
        pendingAuthRequest,
      );

      expect(deviceApprovalsClient.make_device_approval).toHaveBeenCalledWith(organizationId, {
        wrappedOrganizationPrivateKey: "encryptedPrivateKey",
        accountRecoveryKey: "resetPasswordKey",
        v2UpgradeToken: undefined,
        devicePublicKey: "publicKey1",
      } as DeviceApprovalRequest);
      expect(organizationAuthRequestApiService.approvePendingRequest).toHaveBeenCalledWith(
        organizationId,
        "requestId1",
        encryptedUserKey,
      );
    });

    it("approves the pending auth request with the member's V2 user key from the V2 upgrade token", async () => {
      organizationUserApiService.getOrganizationUserResetPasswordDetails.mockResolvedValue(
        new OrganizationUserResetPasswordDetailsResponse({
          resetPasswordKey: "resetPasswordKey",
          encryptedPrivateKey: "encryptedPrivateKey",
          v2UpgradeToken: { wrappedUserKey1, wrappedUserKey2 },
        }),
      );

      await organizationAuthRequestService.approvePendingRequest(
        organizationId,
        pendingAuthRequest,
      );

      expect(deviceApprovalsClient.make_device_approval).toHaveBeenCalledWith(organizationId, {
        wrappedOrganizationPrivateKey: "encryptedPrivateKey",
        accountRecoveryKey: "resetPasswordKey",
        v2UpgradeToken: {
          wrapped_user_key_1: wrappedUserKey1,
          wrapped_user_key_2: wrappedUserKey2,
        },
        devicePublicKey: "publicKey1",
      } as DeviceApprovalRequest);
      expect(organizationAuthRequestApiService.approvePendingRequest).toHaveBeenCalledWith(
        organizationId,
        "requestId1",
        encryptedUserKey,
      );
    });

    it("does not approve the pending auth request when the SDK fails to make the device approval", async () => {
      organizationUserApiService.getOrganizationUserResetPasswordDetails.mockResolvedValue(
        new OrganizationUserResetPasswordDetailsResponse({
          resetPasswordKey: "resetPasswordKey",
          encryptedPrivateKey: "encryptedPrivateKey",
          v2UpgradeToken: { wrappedUserKey1, wrappedUserKey2 },
        }),
      );
      const error = new Error(
        "The upgrade token could not be unwrapped with the member's V1 user key",
      );
      deviceApprovalsClient.make_device_approval.mockImplementation(() => {
        throw error;
      });

      await expect(
        organizationAuthRequestService.approvePendingRequest(organizationId, pendingAuthRequest),
      ).rejects.toBe(error);
      expect(organizationAuthRequestApiService.approvePendingRequest).not.toHaveBeenCalled();
    });
  });
});
