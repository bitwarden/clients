import { CommonModule } from "@angular/common";
import { ChangeDetectionStrategy, Component, inject, input } from "@angular/core";

import { NavigationModule, SideNavService, SideNavVariant } from "@bitwarden/components";
import { VaultTourCalloutComponent } from "@bitwarden/vault";

import { AccountSwitcherV2Component } from "../../auth/components/account-switcher/account-switcher-v2.component";
import { DesktopPremiumTrialCardComponent } from "../../billing/components/desktop-premium-trial-card.component";

@Component({
  selector: "app-side-nav",
  templateUrl: "desktop-side-nav.component.html",
  imports: [
    CommonModule,
    NavigationModule,
    AccountSwitcherV2Component,
    DesktopPremiumTrialCardComponent,
    VaultTourCalloutComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DesktopSideNavComponent {
  readonly variant = input<SideNavVariant>("primary");
  protected readonly sideNavService = inject(SideNavService);
}
