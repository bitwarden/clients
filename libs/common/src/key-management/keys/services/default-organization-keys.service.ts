import { concatMap, firstValueFrom } from "rxjs";

import { OrganizationId as SdkOrganizationId } from "@bitwarden/sdk-internal";
import { UserId } from "@bitwarden/user-core";

import { asUuid, SdkService } from "../../../platform/abstractions/sdk/sdk.service";
import { OrganizationId } from "../../../types/guid";

import {
  NewOrganizationKeys,
  OrganizationKeyPair,
  OrganizationKeysService,
} from "./abstractions/organization-keys.service";

export class DefaultOrganizationKeysService implements OrganizationKeysService {
  constructor(private sdkService: SdkService) {}

  async makeOrganizationKeys(
    userId: UserId,
    defaultCollectionName: string,
  ): Promise<NewOrganizationKeys> {
    const keys = await firstValueFrom(
      this.sdkService.userClient$(userId).pipe(
        concatMap(async (sdk) => {
          using ref = sdk.take();
          return await ref.value
            .organization_crypto_management()
            .make_org_keys(defaultCollectionName);
        }),
      ),
    );

    return {
      encryptedOrganizationKey: keys.organizationKey,
      publicKey: keys.keyPair.publicKey,
      encryptedPrivateKey: keys.keyPair.wrappedPrivateKey,
      encryptedCollectionName: keys.defaultCollectionName,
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
}
