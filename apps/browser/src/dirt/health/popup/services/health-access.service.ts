import { inject, Injectable } from "@angular/core";
import { CanActivateFn, Router } from "@angular/router";
import { Observable, of, combineLatest, map, switchMap } from "rxjs";

import { HealthActive, HealthInactive } from "@bitwarden/assets/svg";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { ProductTierType } from "@bitwarden/common/billing/enums";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { UserId } from "@bitwarden/common/types/guid";
import { BottomNavigationButton, ToastService } from "@bitwarden/components";
import { BROWSER_HEALTH_DISK, StateProvider, UserKeyDefinition } from "@bitwarden/state";

/**
 * Service responsible for determining access to the browser extension Health report feature.
 */
@Injectable({
  providedIn: "root",
})
export class HealthAccessService {
  private configService = inject(ConfigService);
  private organizationService = inject(OrganizationService);
  private stateProvider = inject(StateProvider);

  /**
   * Given a UserId, returns an observable that emits true when the User has access to the Health report feature.
   * The Health report feature is only available to Users with personal accounts or belonging to free/family Organizations.
   *
   * @param userId A User's ID.
   * @returns An observable that emits true if the User has access to the Health report feature, false otherwise.
   */
  healthEnabled$(userId: UserId): Observable<boolean> {
    return combineLatest([
      this.configService.getFeatureFlag$(FeatureFlag.BrowserExtensionHealthReport),
      of(userId).pipe(
        switchMap((userId) =>
          this.organizationService.organizations$(userId).pipe(
            map((orgs) => {
              // Users with personal accounts (i.e. no Organization membership)
              if (!orgs || orgs.length === 0) {
                return true;
              }

              return orgs.every(
                (org) =>
                  org.productTierType === ProductTierType.Free ||
                  org.productTierType === ProductTierType.Families,
              );
            }),
          ),
        ),
      ),
    ]).pipe(
      map(([healthFlagEnabled, userHasHealthAccess]) => healthFlagEnabled && userHasHealthAccess),
    );
  }

  /**
   * Given a UserId, returns an observable that emits true/false based on whether the User has opened the Health report feature.
   *
   * @param userId A User's ID.
   * @returns An observable that emits true if the User has opened the Health report feature, false otherwise.
   */
  healthHasBeenOpened$(userId: UserId): Observable<boolean> {
    return this.stateProvider
      .getUserState$(HEALTH_TAB_OPENED_KEY, userId)
      .pipe(map((hasBeenOpened) => hasBeenOpened ?? false));
  }

  /**
   * For the provided UserId, updates a flag that indicates the User has navigated into the Health report feature.
   *
   * @param userId - A User's ID.
   */
  async setHealthHasBeenOpened(userId: UserId): Promise<void> {
    await this.stateProvider.setUserState(HEALTH_TAB_OPENED_KEY, true, userId);
  }

  /**
   * Given a UserId, returns an observable that emits true/false based on whether the User has run a Health scan (i.e. completed the introduction CTA).
   *
   * @param userId A User's ID.
   * @returns An observable that emits true if the User has run a Health scan, false otherwise.
   */
  hasRunHealthScan$(userId: UserId): Observable<boolean> {
    return this.stateProvider
      .getUserState$(RUN_HEALTH_SCAN_KEY, userId)
      .pipe(map((hasRunScan) => hasRunScan ?? false));
  }

  /**
   * For the provided UserId, updates a flag that indicates the User has run a Health scan (i.e. completed the introduction CTA).
   *
   * @param userId - A User's ID.
   */
  async setHasRunHealthScan(userId: UserId): Promise<void> {
    await this.stateProvider.setUserState(RUN_HEALTH_SCAN_KEY, true, userId);
  }

  /**
   * Given a UserId, returns an observable that emits true/false based on whether the User has been shown the
   * Premium upgrade nudge over their Health report. It is shown once, so a later visit gets the locked report alone.
   *
   * @param userId A User's ID.
   * @returns An observable that emits true if the User has been shown the upgrade nudge, false otherwise.
   */
  upgradeNudgeShown$(userId: UserId): Observable<boolean> {
    return this.stateProvider
      .getUserState$(UPGRADE_NUDGE_SHOWN_KEY, userId)
      .pipe(map((shown) => shown ?? false));
  }

  /**
   * For the provided UserId, updates a flag that indicates the User has been shown the Premium upgrade nudge over
   * their Health report.
   *
   * @param userId - A User's ID.
   */
  async setUpgradeNudgeShown(userId: UserId): Promise<void> {
    await this.stateProvider.setUserState(UPGRADE_NUDGE_SHOWN_KEY, true, userId);
  }

  /**
   * Given a UserId, returns an observable that emits the Health tab's entry in the popup's bottom navigation.
   *
   * @param userId A User's ID.
   * @returns An observable that emits the Health tab button, or `undefined` when the User does not have access to the Health report feature.
   */
  healthNavButton$(userId: UserId): Observable<BottomNavigationButton | undefined> {
    return combineLatest([this.healthEnabled$(userId), this.healthHasBeenOpened$(userId)]).pipe(
      map(([healthEnabled, healthTabOpened]) =>
        healthEnabled
          ? ({
              label: "health",
              page: "/tabs/health",
              icon: HealthInactive,
              iconActive: HealthActive,
              showBerry: !healthTabOpened,
            } as BottomNavigationButton)
          : undefined,
      ),
    );
  }
}

const HEALTH_OVERVIEW_ROUTE = "/tabs/health";

const HEALTH_TAB_OPENED_KEY = new UserKeyDefinition<boolean>(
  BROWSER_HEALTH_DISK,
  "healthTabOpened",
  {
    deserializer: (value) => value ?? false,
    clearOn: [],
  },
);
const RUN_HEALTH_SCAN_KEY = new UserKeyDefinition<boolean>(
  BROWSER_HEALTH_DISK,
  "hasRunHealthScan",
  {
    deserializer: (value) => value ?? false,
    clearOn: [],
  },
);

const UPGRADE_NUDGE_SHOWN_KEY = new UserKeyDefinition<boolean>(
  BROWSER_HEALTH_DISK,
  "healthUpgradeNudgeShown",
  {
    deserializer: (value) => value ?? false,
    clearOn: [],
  },
);

export const canAccessHealth: CanActivateFn = () => {
  const router = inject(Router);
  const toastService = inject(ToastService);
  const i18nService = inject(I18nService);
  const accountService = inject(AccountService);
  const healthAccessService = inject(HealthAccessService);

  return accountService.activeAccount$.pipe(
    switchMap((user) => (user?.id ? healthAccessService.healthEnabled$(user.id) : of(false))),
    map((hasAccess) => {
      if (!hasAccess) {
        toastService.showToast({
          variant: "error",
          title: "",
          message: i18nService.t("noPermissionsViewPage"),
        });

        return router.createUrlTree(["/tabs/vault"]);
      }
      return true;
    }),
  );
};

/**
 * Guards the Health risk-category detail routes, which are the Premium part of the
 * feature: the Health tab itself is open to everyone {@link canAccessHealth} lets
 * through, showing the gauge with the categories locked.
 *
 * The check cannot live in the Health Overview's locked state alone, because these
 * routes are reachable without passing through it: the popup restores the last route
 * it was on, and popping out gives an address bar.
 *
 * Redirects silently rather than toasting. Route restoration can land a lapsed user
 * here having done nothing, and an error toast for that reads as a fault.
 */
export const canAccessHealthDetail: CanActivateFn = () => {
  const router = inject(Router);
  const accountService = inject(AccountService);
  const billingAccountProfileStateService = inject(BillingAccountProfileStateService);

  return accountService.activeAccount$.pipe(
    switchMap((user) =>
      user?.id ? billingAccountProfileStateService.hasPremiumFromAnySource$(user.id) : of(false),
    ),
    map((hasPremium) => hasPremium || router.createUrlTree([HEALTH_OVERVIEW_ROUTE])),
  );
};
