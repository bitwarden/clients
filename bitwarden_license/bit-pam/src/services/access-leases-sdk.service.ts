import { catchError, firstValueFrom, switchMap } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { asUuid, SdkService } from "@bitwarden/common/platform/abstractions/sdk/sdk.service";
import { UserId } from "@bitwarden/common/types/guid";
import type {
  AccessLeaseExtensionRequest,
  AccessLeaseId,
  AccessLeaseRevokeRequest,
  AccessLeaseView,
  AccessRequestView,
  Cipher as SdkCipher,
  CipherId,
  CipherView as SdkCipherView,
} from "@bitwarden/sdk-internal";

import { AccessLeaseSdkService } from "../abstractions/access-lease-sdk.service";

export class AccessLeasesSdkService implements AccessLeaseSdkService {
  constructor(
    private sdkService: SdkService,
    private accountService: AccountService,
    private logService: LogService,
  ) {}

  async listMyLeases(userId?: UserId): Promise<AccessLeaseView[]> {
    userId ??= await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId));
    return firstValueFrom(
      this.sdkService.userClient$(userId).pipe(
        switchMap(async (sdk) => {
          using ref = sdk.take();
          return await ref.value.commercial().pam().leases().list_mine();
        }),
        catchError((error: unknown) => {
          this.logService.error(`Failed to list leases: ${error}`);
          throw error;
        }),
      ),
    );
  }

  async extendLease(
    id: AccessLeaseId,
    request: AccessLeaseExtensionRequest,
  ): Promise<AccessRequestView> {
    const userId = await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId));
    return firstValueFrom(
      this.sdkService.userClient$(userId).pipe(
        switchMap(async (sdk) => {
          using ref = sdk.take();
          return await ref.value.commercial().pam().leases().extend(id, request);
        }),
        catchError((error: unknown) => {
          this.logService.error(`Failed to extend lease: ${error}`);
          throw error;
        }),
      ),
    );
  }

  async endLease(id: AccessLeaseId, request: AccessLeaseRevokeRequest): Promise<void> {
    const userId = await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId));
    await firstValueFrom(
      this.sdkService.userClient$(userId).pipe(
        switchMap(async (sdk) => {
          using ref = sdk.take();
          return await ref.value.commercial().pam().leases().end(id, request);
        }),
        catchError((error: unknown) => {
          this.logService.error(`Failed to end lease: ${error}`);
          throw error;
        }),
      ),
    );
  }

  async leasedCipher(cipherId: string): Promise<SdkCipherView | undefined> {
    const userId = await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId));
    return firstValueFrom(
      this.sdkService.userClient$(userId).pipe(
        switchMap(async (sdk) => {
          using ref = sdk.take();
          return await ref.value
            .commercial()
            .pam()
            .leases()
            .leased_cipher(asUuid<CipherId>(cipherId));
        }),
        catchError((error: unknown) => {
          this.logService.error(`Failed to read leased cipher: ${error}`);
          throw error;
        }),
      ),
    );
  }

  async leasedCipherEncrypted(userId: UserId, cipherId: string): Promise<SdkCipher | undefined> {
    return firstValueFrom(
      this.sdkService.userClient$(userId).pipe(
        switchMap(async (sdk) => {
          using ref = sdk.take();
          return await ref.value
            .commercial()
            .pam()
            .leases()
            .leased_cipher_encrypted(asUuid<CipherId>(cipherId));
        }),
        catchError((error: unknown) => {
          this.logService.error(`Failed to read leased cipher: ${error}`);
          throw error;
        }),
      ),
    );
  }
}
