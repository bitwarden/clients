import { CommonModule } from "@angular/common";
import { ChangeDetectionStrategy, Component, inject, input } from "@angular/core";

import {
  NavigationModule,
  SideNavHeaderBorder,
  SideNavService,
  SideNavVariant,
} from "@bitwarden/components";
import { VaultTourCalloutComponent } from "@bitwarden/vault";

import { AccountSwitcherV2Component } from "../../auth/components/account-switcher/account-switcher-v2.component";

import { DesktopProductSwitcherComponent } from "./product-switcher/desktop-product-switcher.component";

@Component({
  selector: "app-side-nav",
  templateUrl: "desktop-side-nav.component.html",
  imports: [
    CommonModule,
    NavigationModule,
    AccountSwitcherV2Component,
    DesktopProductSwitcherComponent,
    VaultTourCalloutComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DesktopSideNavComponent {
  readonly variant = input<SideNavVariant>("primary");
  readonly headerBorder = input<SideNavHeaderBorder>("scrolled");
  protected readonly sideNavService = inject(SideNavService);
}
