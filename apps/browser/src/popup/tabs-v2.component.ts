import { Component, inject } from "@angular/core";
import { takeUntilDestroyed, toObservable } from "@angular/core/rxjs-interop";
import { NavigationEnd, Router } from "@angular/router";
import { combineLatest, concatMap, filter, map, Observable, startWith, switchMap } from "rxjs";

import { NudgesService } from "@bitwarden/angular/vault";
import {
  VaultInactive,
  VaultActive,
  GeneratorInactive,
  GeneratorActive,
  SendInactive,
  SendActive,
  SettingsInactive,
  SettingsActive,
} from "@bitwarden/assets/svg";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { AutofillSettingsServiceAbstraction } from "@bitwarden/common/autofill/services/autofill-settings.service";
import { BottomNavigationButton } from "@bitwarden/components";
import { SendPolicyService } from "@bitwarden/send-ui";
import {
  ALL_ITEMS_SCOPE,
  parseVaultScope,
  VAULT_BASE_ROUTE,
  vaultScopeCommands,
} from "@bitwarden/vault";

import {
  PremiumTrialBerry,
  PremiumTrialBerryService,
} from "../billing/popup/premium-trial/premium-trial-berry.service";
import { HealthAccessService } from "../dirt/health/popup/services/health-access.service";
import { VaultPopupListTableFiltersService } from "../vault/popup/services/vault-popup-list-table-filters.service";

// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  selector: "app-tabs-v2",
  templateUrl: "./tabs-v2.component.html",
  standalone: false,
})
export class TabsV2Component {
  constructor(
    private nudgesService: NudgesService,
    private accountService: AccountService,
    private autofillSettingsService: AutofillSettingsServiceAbstraction,
  ) {
    // A reverse Premium trial's teal dot on a tab goes once the user is on that tab.
    combineLatest([
      this.userId$,
      this.router.events.pipe(
        filter((event) => event instanceof NavigationEnd),
        map((event) => event.urlAfterRedirects),
        startWith(this.router.url),
      ),
    ])
      .pipe(
        concatMap(([userId, url]) => this.premiumTrialBerryService.clearForUrl(userId, url)),
        takeUntilDestroyed(),
      )
      .subscribe();
  }

  private sendPolicyService = inject(SendPolicyService);
  private healthAccessService = inject(HealthAccessService);
  private readonly premiumTrialBerryService = inject(PremiumTrialBerryService);
  private readonly router = inject(Router);
  private readonly listFiltersService = inject(VaultPopupListTableFiltersService);
  private readonly vaultBasePath = inject(VAULT_BASE_ROUTE);

  private userId$ = this.accountService.activeAccount$.pipe(getUserId);
  private hasActiveBadges$ = this.userId$.pipe(
    switchMap((userId) => this.nudgesService.hasActiveBadges$(userId)),
  );

  private showSettingsBerry$ = combineLatest([
    this.hasActiveBadges$,
    this.autofillSettingsService.showClipboardSettingUpdateNotification$,
  ]).pipe(map(([hasBadges, showClipboard]) => hasBadges || showClipboard));

  private healthNavButton$ = this.userId$.pipe(
    switchMap((userId) => this.healthAccessService.healthNavButton$(userId)),
  );

  private premiumTrialBerries$ = this.userId$.pipe(
    switchMap((userId) => this.premiumTrialBerryService.visible$(userId)),
  );

  private sendEnabled$ = this.sendPolicyService.disableSend$.pipe(
    map((disableSend) => !disableSend),
  );

  protected navButtons$: Observable<BottomNavigationButton[]> = combineLatest([
    this.showSettingsBerry$.pipe(startWith(false)),
    this.sendEnabled$.pipe(startWith(true)),
    this.healthNavButton$.pipe(startWith(undefined)),
    toObservable(this.listFiltersService.cachedVaultScopeId).pipe(startWith(null)),
    toObservable(this.listFiltersService.cachedVaultScopeCollection).pipe(startWith(null)),
    this.premiumTrialBerries$.pipe(startWith(new Set<PremiumTrialBerry>())),
  ]).pipe(
    map(([showBerry, sendEnabled, healthNavButton, scopeId, collectionSegment, trialBerries]) => {
      // A trial's dot is teal, to tell it from the red dot of a notification.
      const trialBerry = (berry: PremiumTrialBerry): Partial<BottomNavigationButton> =>
        trialBerries.has(berry) ? { showBerry: true, berryVariant: "accentPrimary" } : {};
      const scope = parseVaultScope(scopeId, collectionSegment) ?? ALL_ITEMS_SCOPE;
      const vaultPage = vaultScopeCommands(scope, this.vaultBasePath).join("/");
      const buttons: BottomNavigationButton[] = [
        {
          label: "vault",
          page: vaultPage,
          icon: VaultInactive,
          iconActive: VaultActive,
        },
        {
          label: "generator",
          page: "/tabs/generator",
          icon: GeneratorInactive,
          iconActive: GeneratorActive,
        },
        ...(sendEnabled
          ? [
              {
                label: "send",
                page: "/tabs/send",
                icon: SendInactive,
                iconActive: SendActive,
                ...trialBerry(PremiumTrialBerry.SendTab),
              } as BottomNavigationButton,
            ]
          : []),
        ...(healthNavButton
          ? [{ ...healthNavButton, ...trialBerry(PremiumTrialBerry.HealthTab) }]
          : []),
        {
          label: "settings",
          page: "/tabs/settings",
          icon: SettingsInactive,
          iconActive: SettingsActive,
          showBerry,
        },
      ];
      return buttons;
    }),
  );
}
