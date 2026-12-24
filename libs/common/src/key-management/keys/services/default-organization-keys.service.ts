import { concatMap, firstValueFrom } from "rxjs";

// eslint-disable-next-line no-restricted-imports
import { KeyService } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import { EncryptService, EncString } from "@bitwarden/legacy-crypto";
import {
  OrganizationId as SdkOrganizationId,
  UnsignedSharedKey,
  UnsignedSharedKeyNamespace,
} from "@bitwarden/sdk-internal";
import { UserId } from "@bitwarden/user-core";

import { asUuid, SdkService } from "../../../platform/abstractions/sdk/sdk.service";
import { OrganizationId } from "../../../types/guid";

import {
  NewOrganizationKeys,
  OrganizationKeyPair,
  OrganizationKeysService,
} from "./abstractions/organization-keys.service";

export class DefaultOrganizationKeysService implements OrganizationKeysService {
  constructor(
    private sdkService: SdkService,
    private keyService: KeyService,
    private encryptService: EncryptService,
  ) {}

  async makeOrganizationKeys(
    userId: UserId,
    defaultCollectionName: string,
  ): Promise<NewOrganizationKeys> {
    const keys = await firstValueFrom(
      this.sdkService.userClient$(userId).pipe(
        concatMap(async (sdk) => {
          using ref = sdk.take();
          return await ref.value.organization_crypto_management().make_org_keys();
        }),
      ),
    );

    const encryptedCollectionName = await this.encryptCollectionName(
      userId,
      keys.organizationKey,
      defaultCollectionName,
    );

    return {
      encryptedOrganizationKey: keys.organizationKey,
      publicKey: keys.keyPair.publicKey,
      encryptedPrivateKey: keys.keyPair.wrappedPrivateKey,
      encryptedCollectionName,
    };
  }

  async makeKeyPairForBackfill(
    userId: UserId,
    organizationId: OrganizationId,
  ): Promise<OrganizationKeyPair> {
    const keyPair = await firstValueFrom(
      this.sdkService.userClient$(userId).pipe(
        concatMap(async (sdk) => {
          using ref = sdk.take();
          return await ref.value
            .organization_crypto_management()
            .make_org_keys_for_backfill(asUuid<SdkOrganizationId>(organizationId));
        }),
      ),
    );

    return {
      publicKey: keyPair.publicKey,
      encryptedPrivateKey: keyPair.wrappedPrivateKey,
    };
  }

  /** Decapsulates the new organization key and encrypts the collection name with it. */
  private async encryptCollectionName(
    userId: UserId,
    encapsulatedOrganizationKey: UnsignedSharedKey,
    collectionName: string,
  ): Promise<string> {
    const userPrivateKey = await firstValueFrom(this.keyService.userPrivateKey$(userId));
    if (userPrivateKey == null) {
      throw new Error("No user private key found.");
    }

    const organizationKey = await this.encryptService.decapsulateKeyUnsigned(
      new EncString(encapsulatedOrganizationKey),
      userPrivateKey,
      UnsignedSharedKeyNamespace.OrganizationKey,
    );
    const encryptedName = await this.encryptService.encryptString(collectionName, organizationKey);

    return encryptedName.encryptedString;
  }
}
