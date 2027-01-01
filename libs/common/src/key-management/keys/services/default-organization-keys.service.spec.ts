import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

// eslint-disable-next-line no-restricted-imports
import { KeyService } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import { EncryptService, EncString, SymmetricCryptoKey } from "@bitwarden/legacy-crypto";
import {
  OrganizationCryptoManagementClient,
  UnsignedSharedKeyNamespace,
} from "@bitwarden/sdk-internal";
import { UserId } from "@bitwarden/user-core";

import { MockSdkService } from "../../../platform/spec/mock-sdk.service";
import { OrganizationId } from "../../../types/guid";
import { UserPrivateKey } from "../../../types/key";

import { DefaultOrganizationKeysService } from "./default-organization-keys.service";

const USER_ID = "00000000-0000-0000-0000-000000000001" as UserId;
const ORGANIZATION_ID = "00000000-0000-0000-0000-000000000002" as OrganizationId;
const COLLECTION_NAME = "Default collection";

const ENCAPSULATED_ORGANIZATION_KEY = "4.organization-key";
const ENCRYPTED_COLLECTION_NAME = "2.collection-name";
const USER_PRIVATE_KEY = new Uint8Array([1, 2, 3]) as UserPrivateKey;

const KEY_PAIR = { publicKey: "public-key", wrappedPrivateKey: "2.wrapped-private-key" };

describe("DefaultOrganizationKeysService", () => {
  let sdkService: MockSdkService;
  let organizationCryptoManagement: ReturnType<typeof mock<OrganizationCryptoManagementClient>>;
  let keyService: MockProxy<KeyService>;
  let encryptService: MockProxy<EncryptService>;
  let service: DefaultOrganizationKeysService;

  beforeEach(() => {
    sdkService = new MockSdkService();
    organizationCryptoManagement = mock<OrganizationCryptoManagementClient>();
    sdkService.simulate
      .userLogin(USER_ID)
      .organization_crypto_management.mockReturnValue(organizationCryptoManagement);
    keyService = mock<KeyService>();
    encryptService = mock<EncryptService>();
    service = new DefaultOrganizationKeysService(sdkService, keyService, encryptService);
  });

  describe("makeOrganizationKeys", () => {
    beforeEach(() => {
      organizationCryptoManagement.make_org_keys.mockResolvedValue({
        organizationKey: ENCAPSULATED_ORGANIZATION_KEY,
        keyPair: KEY_PAIR,
      } as any);
    });

    it("returns the SDK's keys and the collection name encrypted with the organization key", async () => {
      const organizationKey = new SymmetricCryptoKey(new Uint8Array(64));
      keyService.userPrivateKey$.mockReturnValue(of(USER_PRIVATE_KEY));
      encryptService.decapsulateKeyUnsigned.mockResolvedValue(organizationKey);
      encryptService.encryptString.mockResolvedValue(new EncString(ENCRYPTED_COLLECTION_NAME));

      const keys = await service.makeOrganizationKeys(USER_ID, COLLECTION_NAME);

      expect(keyService.userPrivateKey$).toHaveBeenCalledWith(USER_ID);
      expect(encryptService.decapsulateKeyUnsigned).toHaveBeenCalledWith(
        new EncString(ENCAPSULATED_ORGANIZATION_KEY),
        USER_PRIVATE_KEY,
        UnsignedSharedKeyNamespace.OrganizationKey,
      );
      expect(encryptService.encryptString).toHaveBeenCalledWith(COLLECTION_NAME, organizationKey);
      expect(keys).toEqual({
        encryptedOrganizationKey: ENCAPSULATED_ORGANIZATION_KEY,
        publicKey: KEY_PAIR.publicKey,
        encryptedPrivateKey: KEY_PAIR.wrappedPrivateKey,
        encryptedCollectionName: ENCRYPTED_COLLECTION_NAME,
      });
    });

    it("throws when the user has no private key", async () => {
      keyService.userPrivateKey$.mockReturnValue(of(null));

      await expect(service.makeOrganizationKeys(USER_ID, COLLECTION_NAME)).rejects.toThrow(
        "No user private key",
      );
      expect(encryptService.encryptString).not.toHaveBeenCalled();
    });
  });

  describe("makeKeyPairForBackfill", () => {
    it("returns the SDK's key pair for the organization", async () => {
      organizationCryptoManagement.make_org_keys_for_backfill.mockResolvedValue(KEY_PAIR as any);

      const keyPair = await service.makeKeyPairForBackfill(USER_ID, ORGANIZATION_ID);

      expect(organizationCryptoManagement.make_org_keys_for_backfill).toHaveBeenCalledWith(
        ORGANIZATION_ID,
      );
      expect(keyPair).toEqual({
        publicKey: KEY_PAIR.publicKey,
        encryptedPrivateKey: KEY_PAIR.wrappedPrivateKey,
      });
    });
  });
});
