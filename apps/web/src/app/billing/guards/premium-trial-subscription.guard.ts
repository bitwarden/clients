import { inject } from "@angular/core";
import { CanMatchFn } from "@angular/router";
import { catchError, from, map, of, switchMap, take } from "rxjs";

import { PremiumTrialEndPromptService } from "@bitwarden/angular/billing/components/premium-trial";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { SubscriptionPreviewService } from "@bitwarden/web-vault/app/billing/services/subscription-preview.service";

/**
 * Matches while the trial pill is shown, during a reverse Premium trial and for the days after it
 * ends, unless the user has a subscription. The subscription page shows the trial for exactly as
 * long as the pill leads to it.
 */
export const premiumTrialSubscriptionGuard: CanMatchFn = () => {
  const accountService = inject(AccountService);
  const logService = inject(LogService);
  const premiumTrialEndPromptService = inject(PremiumTrialEndPromptService);
  const subscriptionPreviewService = inject(SubscriptionPreviewService);

  return accountService.activeAccount$.pipe(
    switchMap((account) =>
      account ? premiumTrialEndPromptService.chipVisible$(account.id) : of(false),
    ),
    take(1),
    // A purchase that has not become active yet can leave the trial in the profile.
    switchMap((showsTrial) =>
      showsTrial
        ? from(subscriptionPreviewService.hasAccountSubscription()).pipe(
            map((hasSubscription) => !hasSubscription),
            catchError((error: unknown) => {
              logService.error("Failed to fetch subscription for routing", error);
              return of(true);
            }),
          )
        : of(false),
    ),
  );
};
