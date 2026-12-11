import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { MessageSender } from "@bitwarden/common/platform/messaging";

import { AccessEventService } from "../abstractions/access-event.service";
import { DefaultAccessRefreshService } from "../services/default-access-refresh.service";

import { requestLeaseRefresh } from "./lease-messages";

/**
 * Also asks `PamLeaseRefreshService` to re-read leases after a local action, so it fetches or drops
 * the leased copy the item view swaps in without waiting for the push.
 */
export class LeaseRefreshingAccessRefreshService extends DefaultAccessRefreshService {
  constructor(
    accessEventService: AccessEventService,
    private readonly accountService: AccountService,
    private readonly messageSender: MessageSender,
  ) {
    super(accessEventService);
  }

  override notifyAccessChanged(cipherId?: string): void {
    super.notifyAccessChanged(cipherId);
    void requestLeaseRefresh(this.accountService, this.messageSender);
  }
}
