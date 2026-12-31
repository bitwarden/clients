import { inject } from "@angular/core";
import {
  ActivatedRouteSnapshot,
  CanActivateFn,
  Router,
  RouterStateSnapshot,
  UrlTree,
} from "@angular/router";
import { from, Observable, of } from "rxjs";
import { map, switchMap } from "rxjs/operators";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import {
  PremiumUpgradeNudgeOptions,
  PremiumUpgradeNudgeService,
} from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import { AnonLayoutWrapperComponent } from "@bitwarden/components";

function hasPageToStayOn(router: Router): boolean {
  const page = router.routerState.snapshot.root.firstChild;
  return page != null && page.component !== AnonLayoutWrapperComponent;
}

/**
 * CanActivate guard that checks if the user has premium and otherwise triggers the premium upgrade
 * flow and blocks navigation.
 */
export function hasPremiumGuard(nudgeOptions: PremiumUpgradeNudgeOptions): CanActivateFn {
  return (
    _route: ActivatedRouteSnapshot,
    _state: RouterStateSnapshot,
  ): Observable<boolean | UrlTree> => {
    const router = inject(Router);
    const premiumUpgradePromptService = inject(PremiumUpgradePromptService);
    const billingAccountProfileStateService = inject(BillingAccountProfileStateService);
    const accountService = inject(AccountService);
    const configService = inject(ConfigService);
    const premiumUpgradeNudgeService = inject(PremiumUpgradeNudgeService);

    return from(configService.getFeatureFlag(FeatureFlag.PM42214_FeatureBasedUpgradePaths)).pipe(
      switchMap((featureBasedUpgradePaths) => {
        if (featureBasedUpgradePaths) {
          return premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge(nudgeOptions);
        }

        return accountService.activeAccount$.pipe(
          switchMap((account) =>
            account
              ? billingAccountProfileStateService.hasPremiumFromAnySource$(account.id)
              : of(false),
          ),
          switchMap((userHasPremium: boolean) => {
            // Can't call async method inside observables so instead, wait for service then switch back to the boolean
            if (!userHasPremium) {
              return from(premiumUpgradePromptService.promptForPremium()).pipe(
                switchMap(() => of(userHasPremium)),
              );
            }
            return of(userHasPremium);
          }),
        );
      }),
      map((userHasPremium) =>
        userHasPremium || hasPageToStayOn(router) ? userHasPremium : router.createUrlTree(["/"]),
      ),
    );
  };
}
