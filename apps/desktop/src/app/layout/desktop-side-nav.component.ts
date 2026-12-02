import { CommonModule } from "@angular/common";
import { ChangeDetectionStrategy, Component, inject, input } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { map, of, switchMap } from "rxjs";

import { PremiumTrialChipComponent } from "@bitwarden/angular/billing/components/premium-trial";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { NavigationModule, SideNavService, SideNavVariant } from "@bitwarden/components";
import { VaultTourCalloutComponent } from "@bitwarden/vault";

import { AccountSwitcherV2Component } from "../../auth/components/account-switcher/account-switcher-v2.component";

@Component({
  selector: "app-side-nav",
  templateUrl: "desktop-side-nav.component.html",
  imports: [
    CommonModule,
    NavigationModule,
    AccountSwitcherV2Component,
    PremiumTrialChipComponent,
    VaultTourCalloutComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DesktopSideNavComponent {
  readonly variant = input<SideNavVariant>("primary");
  protected readonly sideNavService = inject(SideNavService);

  private readonly accountService = inject(AccountService);
  private readonly billingAccountProfileStateService = inject(BillingAccountProfileStateService);

  /** Whether the active user was given a reverse Premium trial, running or ended. */
  protected readonly hasPremiumTrial = toSignal(
    this.accountService.activeAccount$.pipe(
      switchMap((account) =>
        account ? this.billingAccountProfileStateService.premiumTrial$(account.id) : of(null),
      ),
      map((trial) => trial != null),
    ),
    { initialValue: false },
  );

  /**
   * Whether the side-nav footer account switcher should render. It replaces the legacy header
   * account switcher (see `DesktopHeaderComponent`) once VFO1 is enabled.
   */
  protected readonly vfo1FoundationEnabled = toSignal(
    inject(ConfigService).getFeatureFlag$(FeatureFlag.VFO1Foundation),
    { initialValue: false },
  );
}
