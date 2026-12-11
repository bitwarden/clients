import { filter, map, merge, Observable, Subject } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { MessageSender } from "@bitwarden/common/platform/messaging";

import { AccessEventService } from "../abstractions/access-event.service";
import { AccessRefreshService } from "../abstractions/access-refresh.service";
import { requestLeaseRefresh } from "../leased-ciphers/lease-messages";

/**
 * Merges local mutations with the server push, per subscription, so a client that never opens a
 * gated item never attaches to the push channel. `undefined` on the subject means every cipher.
 *
 * A local mutation also asks `PamLeaseRefreshService` to re-read the leases, so it fetches or drops
 * the leased copy the item view swaps in without waiting for the push.
 */
export class DefaultAccessRefreshService implements AccessRefreshService {
  private readonly changed$ = new Subject<string | undefined>();

  constructor(
    private readonly accessEventService: AccessEventService,
    private readonly accountService: AccountService,
    private readonly messageSender: MessageSender,
  ) {}

  accessChanged$(cipherId?: string): Observable<void> {
    const local$ = this.changed$.pipe(
      filter((changed) => cipherId === undefined || changed === undefined || changed === cipherId),
      // Annotated, since without `strictNullChecks` a bare `undefined` widens to `any` and trips
      // `noImplicitAny`.
      map((): void => undefined),
    );
    return merge(local$, this.accessEventService.accessChanged$());
  }

  notifyAccessChanged(cipherId?: string): void {
    this.changed$.next(cipherId);
    void requestLeaseRefresh(this.accountService, this.messageSender);
  }
}
