import { catchError, firstValueFrom, switchMap } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { asUuid, SdkService } from "@bitwarden/common/platform/abstractions/sdk/sdk.service";
import { OrganizationId } from "@bitwarden/common/types/guid";
import type { OrganizationId as SdkOrganizationId } from "@bitwarden/sdk-internal";

import { GovernanceSdkService } from "../abstractions/governance-sdk.service";
import type { GovernanceSummary } from "../helpers/governance-coverage";

export class DefaultGovernanceSdkService extends GovernanceSdkService {
  constructor(
    private sdkService: SdkService,
    private accountService: AccountService,
    private logService: LogService,
  ) {
    super();
  }

  async getSummary(organizationId: OrganizationId): Promise<GovernanceSummary> {
    const orgId = asUuid<SdkOrganizationId>(organizationId);
    const userId = await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId));
    return firstValueFrom(
      this.sdkService.userClient$(userId).pipe(
        switchMap(async (sdk) => {
          using ref = sdk.take();
          return await ref.value.commercial().pam().governance().get_summary(orgId);
        }),
        catchError((error: unknown) => {
          this.logService.error(`Failed to get governance summary: ${error}`);
          throw error;
        }),
      ),
    );
  }
}
