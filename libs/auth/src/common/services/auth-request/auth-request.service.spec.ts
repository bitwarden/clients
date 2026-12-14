import { mock, MockProxy } from "jest-mock-extended";
import { firstValueFrom, of } from "rxjs";

import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { DefaultAuthRequestApiService } from "@bitwarden/common/auth/login-via-auth-request";
import { AuthRequestResponse } from "@bitwarden/common/auth/models/response/auth-request.response";
import { FakeMasterPasswordService } from "@bitwarden/common/key-management/master-password/services/fake-master-password.service";
import { ListResponse } from "@bitwarden/common/models/response/list.response";
import { AuthRequestPushNotification } from "@bitwarden/common/models/response/notification.response";
import { AppIdService } from "@bitwarden/common/platform/abstractions/app-id.service";
import { MockSdkService } from "@bitwarden/common/platform/spec/mock-sdk.service";
import { StateProvider } from "@bitwarden/common/platform/state";
import { UserId } from "@bitwarden/common/types/guid";
import { UserKey } from "@bitwarden/common/types/key";
import { newGuid } from "@bitwarden/guid";
import { KeyService } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import { EncryptService, EncString, SymmetricCryptoKey } from "@bitwarden/legacy-crypto";
import { AuthClient, AuthRequestFingerprint } from "@bitwarden/sdk-internal";
import { UnlockService } from "@bitwarden/unlock";

import { AuthRequestService } from "./auth-request.service";

describe("AuthRequestService", () => {
  let sut: AuthRequestService;

  const stateProvider = mock<StateProvider>();
  let masterPasswordService: FakeMasterPasswordService;
  const appIdService = mock<AppIdService>();
  const keyService = mock<KeyService>();
  let sdkService: MockSdkService;
  const encryptService = mock<EncryptService>();
  const apiService = mock<ApiService>();
  const authRequestApiService = mock<DefaultAuthRequestApiService>();
  const accountService = mock<AccountService>();
  const unlockService = mock<UnlockService>();

  let mockPrivateKey: Uint8Array;
  const mockUserId = newGuid() as UserId;

  beforeEach(() => {
    jest.clearAllMocks();
    masterPasswordService = new FakeMasterPasswordService();
    sdkService = new MockSdkService();

    sut = new AuthRequestService(
      appIdService,
      masterPasswordService,
      keyService,
      sdkService,
      encryptService,
      apiService,
      stateProvider,
      authRequestApiService,
      accountService,
      unlockService,
    );

    mockPrivateKey = new Uint8Array(64);
  });

  describe("authRequestPushNotification$", () => {
    it("should emit when sendAuthRequestPushNotification is called", () => {
      const notification = {
        id: "PUSH_NOTIFICATION",
        userId: "USER_ID",
      } as AuthRequestPushNotification;

      const spy = jest.fn();
      sut.authRequestPushNotification$.subscribe(spy);

      sut.sendAuthRequestPushNotification(notification);

      expect(spy).toHaveBeenCalledWith("PUSH_NOTIFICATION");
    });
  });

  describe("AdminAuthRequest", () => {
    it("returns an error when userId isn't provided", async () => {
      await expect(sut.getAdminAuthRequest(undefined)).rejects.toThrow("User ID is required");
      await expect(sut.setAdminAuthRequest(undefined, undefined)).rejects.toThrow(
        "User ID is required",
      );
      await expect(sut.clearAdminAuthRequest(undefined)).rejects.toThrow("User ID is required");
    });

    it("does not allow clearing from setAdminAuthRequest", async () => {
      await expect(sut.setAdminAuthRequest(null, "USER_ID" as UserId)).rejects.toThrow(
        "Auth request is required",
      );
    });
  });

  describe("approveOrDenyAuthRequest", () => {
    const email = "test@email.com";
    const fingerprint = {
      authRequestId: "123",
      fingerprintText: "a-b-c-d-e",
    } as unknown as AuthRequestFingerprint;
    let authClient: MockProxy<AuthClient>;

    beforeEach(() => {
      appIdService.getAppId.mockResolvedValue("APP_ID");
      accountService.activeAccount$ = of({ id: mockUserId } as any);
      accountService.accounts$ = of({ [mockUserId]: { email } } as any);
      authClient = mockAuthClient();
      authClient.approve_auth_request.mockResolvedValue("SHARED_KEY" as any);
    });

    it("should throw if auth request is missing an id", async () => {
      const authRequestNoId = new AuthRequestResponse({ id: "", key: "KEY" });

      await expect(
        sut.approveOrDenyAuthRequest(true, authRequestNoId, fingerprint),
      ).rejects.toThrow("Auth request has no id");
    });

    it("should share the user key through the SDK against the confirmed fingerprint", async () => {
      await sut.approveOrDenyAuthRequest(
        true,
        new AuthRequestResponse({ id: "123", publicKey: "KEY" }),
        fingerprint,
      );

      expect(authClient.approve_auth_request).toHaveBeenCalledWith(fingerprint, email);
      expect(apiService.putAuthRequest).toHaveBeenCalledWith(
        "123",
        expect.objectContaining({ key: "SHARED_KEY", requestApproved: true }),
      );
    });

    it("should not share the user key when denying", async () => {
      await sut.approveOrDenyAuthRequest(
        false,
        new AuthRequestResponse({ id: "123", publicKey: "KEY" }),
        fingerprint,
      );

      expect(authClient.approve_auth_request).not.toHaveBeenCalled();
      expect(apiService.putAuthRequest).toHaveBeenCalledWith(
        "123",
        expect.objectContaining({ key: undefined, requestApproved: false }),
      );
    });
  });

  describe("setUserKeyAfterDecryptingSharedUserKey", () => {
    it("decrypts and sets user key when given valid auth request response and private key", async () => {
      // Arrange
      const mockAuthReqResponse = {
        key: "authReqPublicKeyEncryptedUserKey",
      } as AuthRequestResponse;

      const mockDecryptedUserKey = {} as UserKey;
      jest.spyOn(sut, "decryptPubKeyEncryptedUserKey").mockResolvedValueOnce(mockDecryptedUserKey);

      unlockService.unlockWithDecryptedUserKey.mockResolvedValueOnce(undefined);

      // Act
      await sut.setUserKeyAfterDecryptingSharedUserKey(
        mockAuthReqResponse,
        mockPrivateKey,
        mockUserId,
      );

      // Assert
      expect(sut.decryptPubKeyEncryptedUserKey).toHaveBeenCalledWith(
        mockAuthReqResponse.key,
        mockPrivateKey,
      );
      expect(unlockService.unlockWithDecryptedUserKey).toHaveBeenCalledWith(
        mockUserId,
        mockDecryptedUserKey,
      );
    });
  });

  describe("decryptAuthReqPubKeyEncryptedUserKey", () => {
    it("returns a decrypted user key when given valid public key encrypted user key and an auth req private key", async () => {
      // Arrange
      const mockPubKeyEncryptedUserKey = "pubKeyEncryptedUserKey";
      const mockDecryptedUserKeyBytes = new Uint8Array(64);
      const mockDecryptedUserKey = new SymmetricCryptoKey(mockDecryptedUserKeyBytes) as UserKey;

      encryptService.decapsulateKeyUnsigned.mockResolvedValueOnce(
        new SymmetricCryptoKey(mockDecryptedUserKeyBytes),
      );

      // Act
      const result = await sut.decryptPubKeyEncryptedUserKey(
        mockPubKeyEncryptedUserKey,
        mockPrivateKey,
      );

      // Assert
      expect(encryptService.decapsulateKeyUnsigned).toHaveBeenCalledWith(
        new EncString(mockPubKeyEncryptedUserKey),
        mockPrivateKey,
      );
      expect(result).toEqual(mockDecryptedUserKey);
    });
  });

  describe("getFingerprint", () => {
    it("derives the fingerprint through the SDK with the active user's email", async () => {
      const fingerprint = { fingerprintText: "a-b-c-d-e" } as AuthRequestFingerprint;
      accountService.activeAccount$ = of({ id: mockUserId } as any);
      accountService.accounts$ = of({ [mockUserId]: { email: "test@email.com" } } as any);
      const authClient = mockAuthClient();
      authClient.auth_request_fingerprint.mockResolvedValue(fingerprint);

      const authRequestId = newGuid();

      const result = await sut.getFingerprint(authRequestId);

      expect(authClient.auth_request_fingerprint).toHaveBeenCalledWith(
        authRequestId,
        "test@email.com",
      );
      expect(result).toEqual(fingerprint);
    });
  });

  describe("getLatestAuthRequest", () => {
    it("returns newest authRequest from list of authRequests", async () => {
      const now = minutesAgo(0);
      const fiveMinutesAgo = minutesAgo(5);
      const tenMinutesAgo = minutesAgo(10);

      const newerAuthRequest = createMockAuthRequest(
        "now-request",
        false,
        false,
        now.toISOString(), // newer request
        "1fda13f4-5134-4157-90e3-b4e3fb2d855z",
      );
      const olderAuthRequest = createMockAuthRequest(
        "5-minute-old-request",
        false,
        false,
        fiveMinutesAgo.toISOString(), // older request
        "1fda13f4-5134-4157-90e3-b4e3fb2d855c",
      );
      const oldestAuthRequest = createMockAuthRequest(
        "10-minute-old-request",
        false,
        false,
        tenMinutesAgo.toISOString(), // oldest request
        "1fda13f4-5134-4157-90e3-b4e3fb2d855a",
      );

      const listResponse = new ListResponse(
        { Data: [oldestAuthRequest, olderAuthRequest, newerAuthRequest] },
        AuthRequestResponse,
      );

      // Ensure the mock is properly set up to return the list response
      authRequestApiService.getPendingAuthRequests.mockResolvedValue(listResponse);

      // Act
      const sutReturnValue = await firstValueFrom(sut.getLatestPendingAuthRequest$());

      // Assert
      // Verify the mock was called
      expect(authRequestApiService.getPendingAuthRequests).toHaveBeenCalledTimes(1);
      expect(sutReturnValue.creationDate).toEqual(newerAuthRequest.creationDate);
      expect(sutReturnValue.id).toEqual(newerAuthRequest.id);
    });
  });

  it("returns null from empty list of authRequests", async () => {
    const listResponse = new ListResponse({ Data: [] }, AuthRequestResponse);

    // Ensure the mock is properly set up to return the list response
    authRequestApiService.getPendingAuthRequests.mockResolvedValue(listResponse);

    // Act
    const sutReturnValue = await firstValueFrom(sut.getLatestPendingAuthRequest$());

    // Assert
    // Verify the mock was called
    expect(authRequestApiService.getPendingAuthRequests).toHaveBeenCalledTimes(1);
    expect(sutReturnValue).toBeNull();
  });

  function mockAuthClient(): MockProxy<AuthClient> {
    const client = mock<AuthClient>();
    const sdkClient = sdkService.simulate.userLogin(mockUserId);
    (sdkClient as any).auth = jest.fn().mockReturnValue(client);
    return client;
  }
});

function createMockAuthRequest(
  id: string,
  isAnswered: boolean,
  isExpired: boolean,
  creationDate: string,
  deviceId?: string,
): AuthRequestResponse {
  const authRequestResponse = new AuthRequestResponse({
    id: id,
    publicKey:
      "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA+AIKUBDf4exqE9JDzGJegDzIoaZcNkUeewovgwSJuKuya0mP4CPP00ajmi9GEu6z3VWfB+yzx1O4gxHV/T5s620wnMYm6nAv2gDS+kEaXou4MOt7QMidq4kVhM7aixN2klKivH/E8GFPiMUzNQv0lMQthsVLLWFuMRxYfChe9Cxn9EWp7TYy4rAmi+jSTxzIGj+RC7f2qu2qdPSsKHLXtW7NA0SWhIntWbmc9QxD2nQ4qHgk/qUwvHoUhwKGNCcIDkXqMJ7ChN3v5tX1sFpwhQQrmlwiVC4+sBScfAgyYylfTPnuBd6b3UrC3D34GvHMgDvLjz7LwlBrkSXoF7xWZwIDAQAB",
    requestDeviceIdentifier: "1fda13f4-5134-4157-90e3-b4e3fb2d855c",
    requestDeviceTypeValue: 10,
    requestDeviceType: "Firefox",
    requestIpAddress: "2a04:4e40:9400:0:bb4:3591:d601:f5cc",
    requestCountryName: "united states",
    key: null,
    masterPasswordHash: null,
    creationDate: creationDate, // ISO 8601 date string : "2025-07-11T19:11:17.9866667Z"
    responseDate: null,
    requestApproved: false,
    isAnswered: isAnswered,
    isExpired: isExpired,
    deviceId: deviceId,
  });

  return authRequestResponse;
}

function minutesAgo(minutes: number): Date {
  return new Date(Date.now() - minutes * 60_000);
}
