import { Injectable } from "@angular/core";
import { catchError, combineLatest, from, map, Observable, of, switchMap } from "rxjs";

import { PremiumTrialEndPromptService } from "@bitwarden/angular/billing/components/premium-trial";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { UserId } from "@bitwarden/user-core";
import { SubscriptionPreviewService } from "@bitwarden/web-vault/app/billing/services/subscription-preview.service";

@Injectable({ providedIn: "root" })
export class PremiumSubscriptionRoutingService {
  constructor(
    private accountService: AccountService,
    private billingAccountProfileStateService: BillingAccountProfileStateService,
    private logService: LogService,
    private platformUtilsService: PlatformUtilsService,
    private premiumTrialEndPromptService: PremiumTrialEndPromptService,
    private subscriptionPreviewService: SubscriptionPreviewService,
  ) {}

  getSubscriptionRoute$(): Observable<string | null> {
    const hasPremiumFromAnyOrganization$ = this.ifAccountExistsCheck((userId) =>
      this.billingAccountProfileStateService.hasPremiumFromAnyOrganization$(userId),
    );

    if (this.platformUtilsService.isSelfHost()) {
      const hasPremiumPersonally$ = this.ifAccountExistsCheck((userId) =>
        this.billingAccountProfileStateService.hasPremiumPersonally$(userId),
      );

      return combineLatest([hasPremiumFromAnyOrganization$, hasPremiumPersonally$]).pipe(
        map(([hasPremiumFromAnyOrganization, hasPremiumPersonally]) => {
          if (hasPremiumPersonally) {
            return "settings/subscription/user-subscription";
          }
          if (!hasPremiumFromAnyOrganization) {
            return "settings/subscription/premium";
          }
          return null;
        }),
      );
    }

    const hasSubscription$ = this.ifAccountExistsCheck(() =>
      from(this.subscriptionPreviewService.hasAccountSubscription()).pipe(
        catchError((error: unknown) => {
          this.logService.error("Failed to fetch subscription for routing", error);
          return of(false);
        }),
      ),
    );

    const showsPremiumTrial$ = this.ifAccountExistsCheck((userId) =>
      this.premiumTrialEndPromptService.chipVisible$(userId),
    );

    return combineLatest([
      hasSubscription$,
      hasPremiumFromAnyOrganization$,
      showsPremiumTrial$,
    ]).pipe(
      map(([hasSubscription, hasPremiumFromAnyOrganization, showsPremiumTrial]) => {
        // A user in a reverse Premium trial has no subscription, and the page shows the trial.
        if (showsPremiumTrial) {
          return "settings/subscription/user-subscription";
        }
        if (!hasPremiumFromAnyOrganization || hasSubscription) {
          return hasSubscription
            ? "settings/subscription/user-subscription"
            : "settings/subscription/premium";
        }
        return null;
      }),
    );
  }

  private ifAccountExistsCheck(predicate$: (userId: UserId) => Observable<boolean>) {
    return this.accountService.activeAccount$.pipe(
      switchMap((account) => (account ? predicate$(account.id) : of(false))),
    );
  }
}
