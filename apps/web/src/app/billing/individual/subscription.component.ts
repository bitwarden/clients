// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { Component, OnInit } from "@angular/core";
import { catchError, combineLatest, from, map, Observable, of, switchMap } from "rxjs";

import { PremiumTrialEndPromptService } from "@bitwarden/angular/billing/components/premium-trial";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";

import { SubscriptionPreviewService } from "../services/subscription-preview.service";

// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  templateUrl: "subscription.component.html",
  standalone: false,
})
export class SubscriptionComponent implements OnInit {
  showSubscriptionPageLink$: Observable<boolean>;
  selfHosted: boolean;

  constructor(
    private platformUtilsService: PlatformUtilsService,
    accountService: AccountService,
    subscriptionPreviewService: SubscriptionPreviewService,
    logService: LogService,
    premiumTrialEndPromptService: PremiumTrialEndPromptService,
  ) {
    const hasSubscription$ = accountService.activeAccount$.pipe(
      switchMap((account) => {
        if (!account) {
          return of(false);
        }
        return from(subscriptionPreviewService.hasAccountSubscription()).pipe(
          catchError((error: unknown) => {
            logService.error("Failed to fetch subscription for tab link", error);
            return of(false);
          }),
        );
      }),
    );

    // A user in a reverse Premium trial has no subscription, and the page shows the trial.
    const showsPremiumTrial$ = accountService.activeAccount$.pipe(
      switchMap((account) =>
        account ? premiumTrialEndPromptService.chipVisible$(account.id) : of(false),
      ),
    );

    this.showSubscriptionPageLink$ = combineLatest([hasSubscription$, showsPremiumTrial$]).pipe(
      map(([hasSubscription, showsPremiumTrial]) => hasSubscription || showsPremiumTrial),
    );
  }

  ngOnInit() {
    this.selfHosted = this.platformUtilsService.isSelfHost();
  }
}
