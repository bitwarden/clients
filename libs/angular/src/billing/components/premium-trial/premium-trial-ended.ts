import { inject, Signal } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { map, of, switchMap } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import {
  BillingAccountProfileStateService,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";

/**
 * Whether the active user's reverse Premium trial has ended and they have no other source of
 * premium. Such a user never had a subscription, so messaging about lost premium access should
 * say their trial ended, not that a subscription did. Call from an injection context.
 *
 * It stays `true` for a user who later bought Premium and let it lapse: the client cannot tell
 * that apart from a trial that simply ended.
 */
export function injectPremiumTrialEnded(): Signal<boolean> {
  const accountService = inject(AccountService);
  const billingAccountProfileStateService = inject(BillingAccountProfileStateService);

  return toSignal(
    accountService.activeAccount$.pipe(
      switchMap((account) =>
        account == null ? of(null) : billingAccountProfileStateService.premiumTrial$(account.id),
      ),
      map((trial) => trial?.status === PremiumTrialStatus.Ended),
    ),
    { initialValue: false },
  );
}
