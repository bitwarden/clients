import { Component, inject } from "@angular/core";
import { takeUntilDestroyed, toObservable } from "@angular/core/rxjs-interop";
import { combineLatest, map, Observable, startWith, switchMap } from "rxjs";

import { PremiumTrialEndPromptService } from "@bitwarden/angular/billing/components/premium-trial";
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
  ) {}

  private sendPolicyService = inject(SendPolicyService);
  private healthAccessService = inject(HealthAccessService);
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

  private healthNavButton$ = this.userId$.pipe(
    switchMap((userId) => this.healthAccessService.healthNavButton$(userId)),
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
  ]).pipe(
    map(([showBerry, sendEnabled, healthNavButton, scopeId, collectionSegment]) => {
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
              } as BottomNavigationButton,
            ]
          : []),
        ...(healthNavButton ? [healthNavButton] : []),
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
