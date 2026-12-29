// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { firstValueFrom, map, switchMap, take } from "rxjs";

import {
  OrganizationUserApiService,
  OrganizationUserResetPasswordDetailsResponse,
} from "@bitwarden/admin-console/common";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { asUuid, SdkService } from "@bitwarden/common/platform/abstractions/sdk/sdk.service";
// eslint-disable-next-line no-restricted-imports
import { LegacyCompatKeyService } from "@bitwarden/legacy-crypto";
import {
  EncString as SdkEncString,
  OrganizationId as SdkOrganizationId,
  UnsignedSharedKey,
} from "@bitwarden/sdk-internal";

import { OrganizationAuthRequestApiService } from "./organization-auth-request-api.service";
import { OrganizationAuthRequestUpdateRequest } from "./organization-auth-request-update.request";
import { PendingAuthRequestWithFingerprintView } from "./pending-auth-request-with-fingerprint.view";
import { PendingAuthRequestView } from "./pending-auth-request.view";

export class OrganizationAuthRequestService {
  constructor(
    private organizationAuthRequestApiService: OrganizationAuthRequestApiService,
    private legacyCompatKeyService: LegacyCompatKeyService,
    private organizationUserApiService: OrganizationUserApiService,
    private accountService: AccountService,
    private sdkService: SdkService,
  ) {}

  async listPendingRequests(organizationId: string): Promise<PendingAuthRequestView[]> {
    return await this.organizationAuthRequestApiService.listPendingRequests(organizationId);
  }

  async listPendingRequestsWithFingerprint(
    organizationId: string,
  ): Promise<PendingAuthRequestWithFingerprintView[]> {
    return Promise.all(
      ((await this.listPendingRequests(organizationId)) ?? []).map(
        async (r) =>
          await PendingAuthRequestWithFingerprintView.fromView(r, this.legacyCompatKeyService),
      ),
    );
  }

  async denyPendingRequests(organizationId: string, ...requestIds: string[]): Promise<void> {
    await this.organizationAuthRequestApiService.denyPendingRequests(organizationId, ...requestIds);
  }

  async approvePendingRequests(
    organizationId: string,
    authRequests: PendingAuthRequestView[],
  ): Promise<void> {
    const organizationUserIds = authRequests.map((r) => r.organizationUserId);
    const details =
      await this.organizationUserApiService.getManyOrganizationUserAccountRecoveryDetails(
        organizationId,
        organizationUserIds,
      );

    if (
      details == null ||
      details.data.length == 0 ||
      details.data.some((d) => d.resetPasswordKey == null)
    ) {
      throw new Error(
        "All users must be enrolled in account recovery (password reset) in order for the requests to be approved.",
      );
    }

    const requestsToApprove = await Promise.all(
      authRequests.map(async (r) => {
        const detail = details.data.find((d) => d.organizationUserId === r.organizationUserId);
        const encryptedUserKey = await this.makeEncryptedUserKey(
          organizationId,
          r.publicKey,
          detail,
        );

        return new OrganizationAuthRequestUpdateRequest(r.id, true, encryptedUserKey);
      }),
    );

    await this.organizationAuthRequestApiService.bulkUpdatePendingRequests(
      organizationId,
      requestsToApprove,
    );
  }

  async approvePendingRequest(organizationId: string, authRequest: PendingAuthRequestView) {
    const details = await this.organizationUserApiService.getOrganizationUserResetPasswordDetails(
      organizationId,
      authRequest.organizationUserId,
    );

    if (details == null || details.resetPasswordKey == null) {
      throw new Error(
        "The user must be enrolled in account recovery (password reset) in order for the request to be approved.",
      );
    }

    const encryptedUserKey = await this.makeEncryptedUserKey(
      organizationId,
      authRequest.publicKey,
      details,
    );

    await this.organizationAuthRequestApiService.approvePendingRequest(
      organizationId,
      authRequest.id,
      encryptedUserKey,
    );
  }

  async denyPendingRequest(organizationId: string, requestId: string) {
    await this.organizationAuthRequestApiService.denyPendingRequest(organizationId, requestId);
  }

  /**
   * Encapsulates the member's current user key to the public key of the device that made the
   * request. After a V1 to V2 upgrade, the account recovery key can still hold the member's V1
   * user key; the SDK then unwraps the V2 user key with the V2 upgrade token.
   */
  private async makeEncryptedUserKey(
    organizationId: string,
    devicePublicKey: string,
    accountRecoveryDetails: OrganizationUserResetPasswordDetailsResponse,
  ): Promise<UnsignedSharedKey> {
    return await firstValueFrom(
      this.accountService.activeAccount$.pipe(
        getUserId,
        take(1),
        switchMap((userId) => this.sdkService.userClient$(userId)),
        map((sdk) => {
          using ref = sdk.take();
          return ref.value
            .commercial()
            .device_approvals()
            .make_device_approval(asUuid<SdkOrganizationId>(organizationId), {
              wrappedOrganizationPrivateKey:
                accountRecoveryDetails.encryptedPrivateKey as SdkEncString,
              accountRecoveryKey: accountRecoveryDetails.resetPasswordKey,
              v2UpgradeToken: accountRecoveryDetails.v2UpgradeToken?.toV2UpgradeToken(),
              devicePublicKey,
            }).encryptedUserKey;
        }),
      ),
    );
  }
}
