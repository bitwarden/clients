import { ChangeDetectionStrategy, Component, NO_ERRORS_SCHEMA, signal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { of } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { UserId } from "@bitwarden/common/types/guid";
import { NavigationModule, SideNavService } from "@bitwarden/components";
import { Vfo1TourCalloutService, VaultTourCalloutComponent } from "@bitwarden/vault";

import { WebPremiumTrialPillComponent } from "../billing/components/web-premium-trial-pill.component";
import { UpgradeCalloutComponent } from "../billing/individual/upgrade/upgrade-nav-button/upgrade-callout/upgrade-callout.component";

import { AccountMenuComponent } from "./header/account-menu.component";
import { ProductSwitcherModule } from "./product-switcher/product-switcher.module";
import { ProductSwitcherService } from "./product-switcher/shared/product-switcher.service";
import { WebSideNavComponent } from "./web-side-nav.component";

@Component({
  selector: "app-web-premium-trial-pill",
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class StubWebPremiumTrialPillComponent {}

/** Renders the two slots the trial pill can go in, marked so a test can tell them apart. */
@Component({
  selector: "bit-side-nav",
  template: `
    <div data-slot="footer"><ng-content select="[slot=footer]"></ng-content></div>
    <div data-slot="callout"><ng-content select="[slot=callout]"></ng-content></div>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class StubSideNavComponent {}

describe("WebSideNavComponent", () => {
  const userId = "user-1" as UserId;
  let fixture: ComponentFixture<WebSideNavComponent>;

  const version = signal<"default" | "vfo1">("default");

  const pills = () => fixture.nativeElement.querySelectorAll("app-web-premium-trial-pill");
  const pillIn = (slot: "footer" | "callout") =>
    fixture.nativeElement.querySelector(`[data-slot=${slot}] app-web-premium-trial-pill`);

  beforeEach(async () => {
    version.set("default");

    await TestBed.configureTestingModule({
      imports: [WebSideNavComponent],
      providers: [
        { provide: SideNavService, useValue: { version, open: () => true } },
        {
          provide: ProductSwitcherService,
          useValue: { shouldShowPremiumUpgradeButton$: of(false) },
        },
        { provide: AccountService, useValue: { activeAccount$: of({ id: userId }) } },
        { provide: Vfo1TourCalloutService, useValue: { claimsSlot$: () => of(false) } },
        { provide: ConfigService, useValue: { getFeatureFlag$: () => of(false) } },
      ],
    })
      .overrideComponent(WebSideNavComponent, {
        remove: {
          imports: [
            AccountMenuComponent,
            NavigationModule,
            WebPremiumTrialPillComponent,
            ProductSwitcherModule,
            UpgradeCalloutComponent,
            VaultTourCalloutComponent,
          ],
        },
        add: {
          imports: [StubSideNavComponent, StubWebPremiumTrialPillComponent],
          // The product switcher, account menu and callouts are not under test.
          schemas: [NO_ERRORS_SCHEMA],
        },
      })
      .compileComponents();

    fixture = TestBed.createComponent(WebSideNavComponent);
  });

  // The two versions of the side nav render different slots. A pill in the wrong one is not shown.
  it("puts the pill in the footer of the current side nav", () => {
    fixture.detectChanges();

    expect(pillIn("footer")).not.toBeNull();
    expect(pills()).toHaveLength(1);
  });

  it("puts the pill in the callout slot of the redesigned side nav", () => {
    version.set("vfo1");
    fixture.detectChanges();

    expect(pillIn("callout")).not.toBeNull();
    expect(pills()).toHaveLength(1);
  });
});
