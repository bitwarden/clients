import { TestBed } from "@angular/core/testing";
import { firstValueFrom } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { SdkService } from "@bitwarden/common/platform/abstractions/sdk/sdk.service";
import { MockSdkService } from "@bitwarden/common/platform/spec/mock-sdk.service";
import { mockAccountServiceWith } from "@bitwarden/common/spec";
import { OrganizationId, UserId } from "@bitwarden/common/types/guid";
import { newGuid } from "@bitwarden/guid";

import { KeysInfoService } from "./keys-info.service";

describe("KeysInfoService", () => {
  const userId = newGuid() as UserId;
  const organizationId = newGuid() as OrganizationId;

  let sdkService: MockSdkService;
  let service: KeysInfoService;

  beforeEach(() => {
    sdkService = new MockSdkService();

    TestBed.configureTestingModule({
      providers: [
        KeysInfoService,
        { provide: AccountService, useValue: mockAccountServiceWith(userId) },
        { provide: SdkService, useValue: sdkService },
      ],
    });
    service = TestBed.inject(KeysInfoService);
  });

  describe("userKeys$", () => {
    it("lists a V2 account's keys with algorithm and key ID", async () => {
      sdkService.simulate
        .userLogin(userId)
        .crypto.mockDeep()
        .user_keys_info.mockReturnValue({
          userKey: { algorithm: "XAes256Gcm", keyId: "aa11" },
          privateKey: { algorithm: "RsaOaepSha1", keyId: undefined },
          signingKey: { algorithm: "MlDsa44", keyId: "bb22" },
        });

      const keys = await firstValueFrom(service.userKeys$);

      expect(keys).toEqual({
        signature: [{ name: "userSigningKey", algorithm: "ML-DSA-44", keyId: "bb22" }],
        publicKeyEncryption: [
          { name: "userPrivateKey", algorithm: "RSA-OAEP-SHA1", keyId: undefined },
        ],
        symmetric: [{ name: "userEncryptionKey", algorithm: "XAES-256-GCM", keyId: "aa11" }],
      });
    });

    it("lists no signing key for a V1 account", async () => {
      sdkService.simulate
        .userLogin(userId)
        .crypto.mockDeep()
        .user_keys_info.mockReturnValue({
          userKey: { algorithm: "Aes256CbcHmac", keyId: "aa11" },
          privateKey: { algorithm: "RsaOaepSha1", keyId: undefined },
          signingKey: undefined,
        });

      const keys = await firstValueFrom(service.userKeys$);

      expect(keys.signature).toEqual([]);
      expect(keys.symmetric[0].algorithm).toBe("AES-256-CBC-HMAC-SHA256");
    });

    it("lists no keys when the SDK cannot describe them", async () => {
      sdkService.simulate
        .userLogin(userId)
        .crypto.mockDeep()
        .user_keys_info.mockImplementation(() => {
          throw new Error("The key is not available");
        });

      const keys = await firstValueFrom(service.userKeys$);

      expect(keys).toEqual({ signature: [], publicKeyEncryption: [], symmetric: [] });
    });
  });

  describe("organizationKeys$", () => {
    it("lists the organization's keys", async () => {
      const crypto = sdkService.simulate.userLogin(userId).crypto.mockDeep();
      crypto.organization_keys_info.mockReturnValue({
        organizationKey: { algorithm: "Aes256CbcHmac", keyId: "cc33" },
        privateKey: undefined,
      });

      const keys = await firstValueFrom(service.organizationKeys$(organizationId));

      expect(crypto.organization_keys_info).toHaveBeenCalledWith(organizationId);
      expect(keys).toEqual({
        signature: [],
        publicKeyEncryption: [],
        symmetric: [
          {
            name: "organizationEncryptionKey",
            algorithm: "AES-256-CBC-HMAC-SHA256",
            keyId: "cc33",
          },
        ],
      });
    });
  });
});
