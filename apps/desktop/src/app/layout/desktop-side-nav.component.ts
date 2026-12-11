import { CommonModule } from "@angular/common";
import { ChangeDetectionStrategy, Component, inject, input } from "@angular/core";

import { PremiumTrialChipComponent } from "@bitwarden/angular/billing/components/premium-trial";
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
}
