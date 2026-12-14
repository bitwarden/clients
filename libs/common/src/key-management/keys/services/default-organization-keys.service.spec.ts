import { mock } from "jest-mock-extended";

import { OrganizationCryptoManagementClient } from "@bitwarden/sdk-internal";
import { UserId } from "@bitwarden/user-core";

import { MockSdkService } from "../../../platform/spec/mock-sdk.service";
import { OrganizationId } from "../../../types/guid";

import { DefaultOrganizationKeysService } from "./default-organization-keys.service";

const USER_ID = "00000000-0000-0000-0000-000000000001" as UserId;
const ORGANIZATION_ID = "00000000-0000-0000-0000-000000000002" as OrganizationId;
const COLLECTION_NAME = "Default collection";

const KEY_PAIR = { publicKey: "public-key", wrappedPrivateKey: "2.wrapped-private-key" };

describe("DefaultOrganizationKeysService", () => {
  let sdkService: MockSdkService;
  let organizationCryptoManagement: ReturnType<typeof mock<OrganizationCryptoManagementClient>>;
  let service: DefaultOrganizationKeysService;

  beforeEach(() => {
    sdkService = new MockSdkService();
    organizationCryptoManagement = mock<OrganizationCryptoManagementClient>();
    sdkService.simulate
      .userLogin(USER_ID)
      .organization_crypto_management.mockReturnValue(organizationCryptoManagement);
    service = new DefaultOrganizationKeysService(sdkService);
  });

  describe("makeOrganizationKeys", () => {
    it("returns the SDK's keys and encrypted collection name", async () => {
      organizationCryptoManagement.make_org_keys.mockResolvedValue({
        organizationKey: "organization-key",
        keyPair: KEY_PAIR,
        defaultCollectionName: "2.collection-name",
      } as any);

      const keys = await service.makeOrganizationKeys(USER_ID, COLLECTION_NAME);

      expect(organizationCryptoManagement.make_org_keys).toHaveBeenCalledWith(COLLECTION_NAME);
      expect(keys).toEqual({
        encryptedOrganizationKey: "organization-key",
        publicKey: KEY_PAIR.publicKey,
        encryptedPrivateKey: KEY_PAIR.wrappedPrivateKey,
        encryptedCollectionName: "2.collection-name",
      });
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
