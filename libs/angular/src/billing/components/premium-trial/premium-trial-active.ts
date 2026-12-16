import { inject, Signal } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { map, of, switchMap } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import {
  BillingAccountProfileStateService,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";

/**
 * Whether the active user is in an active reverse Premium trial. `false` for a user with premium
 * personally or from an organization, whose trial is not reported, and once the trial has ended.
 * Call from an injection context.
 */
export function injectPremiumTrialActive(): Signal<boolean> {
  const accountService = inject(AccountService);
  const billingAccountProfileStateService = inject(BillingAccountProfileStateService);

  return toSignal(
    accountService.activeAccount$.pipe(
      switchMap((account) =>
        account == null ? of(null) : billingAccountProfileStateService.premiumTrial$(account.id),
      ),
      map((trial) => trial?.status === PremiumTrialStatus.Active),
    ),
    { initialValue: false },
  );
}
