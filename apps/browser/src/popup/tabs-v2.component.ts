import { Component, computed, inject } from "@angular/core";
import { takeUntilDestroyed, toSignal } from "@angular/core/rxjs-interop";
import { NavigationEnd, Router } from "@angular/router";
import { combineLatest, concatMap, filter, map, startWith, switchMap } from "rxjs";

import { PremiumTrialEndPromptService } from "@bitwarden/angular/billing/components/premium-trial";
import { NudgesService } from "@bitwarden/angular/vault";
import {
  VaultInactive,
  VaultActive,
  GeneratorInactive,
  GeneratorActive,
  HealthInactive,
  HealthActive,
  SendInactive,
  SendActive,
  SettingsInactive,
  SettingsActive,
} from "@bitwarden/assets/svg";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { AutofillSettingsServiceAbstraction } from "@bitwarden/common/autofill/services/autofill-settings.service";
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

  /**
   * Shows the reverse Premium trial's reminder and trial-ended prompt on whichever tab the popup
   * opens on. Every tab route requires a signed-in user with an unlocked vault.
   */
  private readonly premiumTrialEndPrompt = inject(PremiumTrialEndPromptService)
    .promptWhenTrialEnds$.pipe(takeUntilDestroyed())
    .subscribe();

  private userId$ = this.accountService.activeAccount$.pipe(getUserId);
  private hasActiveBadges$ = this.userId$.pipe(
    switchMap((userId) => this.nudgesService.hasActiveBadges$(userId)),
  );

  private showSettingsBerry$ = combineLatest([
    this.hasActiveBadges$,
    this.autofillSettingsService.showClipboardSettingUpdateNotification$,
  ]).pipe(map(([hasBadges, showClipboard]) => hasBadges || showClipboard));

  protected readonly icons = {
    VaultInactive,
    VaultActive,
    GeneratorInactive,
    GeneratorActive,
    SendInactive,
    SendActive,
    HealthInactive,
    HealthActive,
    SettingsInactive,
    SettingsActive,
  };

  protected readonly showSettingsBerry = toSignal(this.showSettingsBerry$, { initialValue: false });

  protected readonly sendEnabled = toSignal(
    this.sendPolicyService.disableSend$.pipe(map((disableSend) => !disableSend)),
    { initialValue: true },
  );

  protected readonly healthEnabled = toSignal(
    this.userId$.pipe(switchMap((userId) => this.healthAccessService.healthEnabled$(userId))),
    { initialValue: false },
  );

  protected readonly showHealthBerry = toSignal(
    this.userId$.pipe(
      switchMap((userId) => this.healthAccessService.healthHasBeenOpened$(userId)),
      map((opened) => !opened),
    ),
    { initialValue: false },
  );

  private readonly premiumTrialBerries = toSignal(
    this.userId$.pipe(switchMap((userId) => this.premiumTrialBerryService.visible$(userId))),
    { initialValue: new Set<PremiumTrialBerry>() as ReadonlySet<PremiumTrialBerry> },
  );

  /** The reverse Premium trial's teal dot on the Send tab, which marks the way back to Send. */
  protected readonly showSendTrialBerry = computed(() =>
    this.premiumTrialBerries().has(PremiumTrialBerry.SendTab),
  );

  /** The trial's teal dot on the Health tab. While it is due it takes the place of Health's own. */
  protected readonly showHealthTrialBerry = computed(() =>
    this.premiumTrialBerries().has(PremiumTrialBerry.HealthTab),
  );

  protected readonly vaultPage = computed(() => {
    const scope =
      parseVaultScope(
        this.listFiltersService.cachedVaultScopeId(),
        this.listFiltersService.cachedVaultScopeCollection(),
      ) ?? ALL_ITEMS_SCOPE;
    return vaultScopeCommands(scope, this.vaultBasePath).join("/");
  });
}
