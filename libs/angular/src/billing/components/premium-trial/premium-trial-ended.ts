import { inject, Signal } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { map, of, switchMap } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import {
  BillingAccountProfileStateService,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";

/**
 * Whether `premiumTrial$` reports that the active user's reverse Premium trial has ended. Call
 * from an injection context.
 *
 * Also `true` for a user who was given a trial and later lost paid or organization Premium: the
 * client only knows the trial's end date.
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
