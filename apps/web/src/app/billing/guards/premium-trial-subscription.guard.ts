import { inject } from "@angular/core";
import { CanMatchFn } from "@angular/router";
import { of, switchMap, take } from "rxjs";

import { PremiumTrialEndPromptService } from "@bitwarden/angular/billing/components/premium-trial";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";

/**
 * Matches while the trial pill is shown: during a reverse Premium trial and for the days after it
 * ends. The subscription page shows the trial for exactly as long as the pill leads to it.
 */
export const premiumTrialSubscriptionGuard: CanMatchFn = () => {
  const accountService = inject(AccountService);
  const premiumTrialEndPromptService = inject(PremiumTrialEndPromptService);

  return accountService.activeAccount$.pipe(
    switchMap((account) =>
      account ? premiumTrialEndPromptService.chipVisible$(account.id) : of(false),
    ),
    take(1),
  );
};
