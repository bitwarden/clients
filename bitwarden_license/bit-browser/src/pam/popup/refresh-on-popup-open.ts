import { firstValueFrom } from "rxjs";

import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getOptionalUserId } from "@bitwarden/common/auth/services/account.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { MessageSender } from "@bitwarden/common/platform/messaging";
import { SyncService } from "@bitwarden/common/platform/sync";

import { PAM_REFRESH_LEASES } from "../lease-messages";

/**
 * The server sends no push when an admin grants or revokes a member's privileged controls, but it
 * does bump the account revision date, so a member of a PAM organization gets a revision check on
 * each popup open. Its completion moves `lastSync$`, which also re-reads leases in the background.
 */
export async function refreshOnPopupOpen(
  accountService: AccountService,
  organizationService: OrganizationService,
  configService: ConfigService,
  syncService: SyncService,
  messageSender: MessageSender,
): Promise<void> {
  const userId = await firstValueFrom(accountService.activeAccount$.pipe(getOptionalUserId));
  if (userId == null) {
    return;
  }

  const [pamEnabled, organizations] = await Promise.all([
    firstValueFrom(configService.userCachedFeatureFlag$(FeatureFlag.Pam, userId)),
    firstValueFrom(organizationService.organizations$(userId)),
  ]);
  if (pamEnabled && organizations.some((organization) => organization.usePam)) {
    // Not awaited, so the popup does not wait on the network to render.
    void syncService.fullSync(false);
    return;
  }

  messageSender.send(PAM_REFRESH_LEASES, { userId });
}
