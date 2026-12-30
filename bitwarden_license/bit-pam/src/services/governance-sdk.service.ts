import { catchError, firstValueFrom, switchMap } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { asUuid, SdkService } from "@bitwarden/common/platform/abstractions/sdk/sdk.service";
import { OrganizationId } from "@bitwarden/common/types/guid";
import type { GatingGapView, OrganizationId as SdkOrganizationId } from "@bitwarden/sdk-internal";

import { GovernanceSdkService } from "../abstractions/governance-sdk.service";

/** {@link GovernanceSdkService} over `client.commercial().pam().governance()`. */
export class DefaultGovernanceSdkService extends GovernanceSdkService {
  constructor(
    private sdkService: SdkService,
    private accountService: AccountService,
    private logService: LogService,
  ) {
    super();
  }

  async listGatingGaps(organizationId: OrganizationId): Promise<GatingGapView[]> {
    const orgId = asUuid<SdkOrganizationId>(organizationId);
    const userId = await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId));
    return firstValueFrom(
      this.sdkService.userClient$(userId).pipe(
        switchMap(async (sdk) => {
          using ref = sdk.take();
          return await ref.value.commercial().pam().governance().gating_gaps(orgId);
        }),
        catchError((error: unknown) => {
          this.logService.error(`Failed to list gating gaps: ${error}`);
          throw error;
        }),
      ),
    );
  }
}
