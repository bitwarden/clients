import { ChangeDetectionStrategy, Component, NO_ERRORS_SCHEMA } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { of } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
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

/** Renders the callout slot the trial pill goes in, marked so a test can find it. */
@Component({
  selector: "bit-side-nav",
  template: ` <div data-slot="callout"><ng-content select="[slot=callout]"></ng-content></div> `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class StubSideNavComponent {}

describe("WebSideNavComponent", () => {
  const userId = "user-1" as UserId;
  let fixture: ComponentFixture<WebSideNavComponent>;

  const pills = () => fixture.nativeElement.querySelectorAll("app-web-premium-trial-pill");
  const pillInCallout = () =>
    fixture.nativeElement.querySelector("[data-slot=callout] app-web-premium-trial-pill");

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [WebSideNavComponent],
      providers: [
        { provide: SideNavService, useValue: { open: () => true } },
        {
          provide: ProductSwitcherService,
          useValue: { shouldShowPremiumUpgradeButton$: of(false) },
        },
        { provide: AccountService, useValue: { activeAccount$: of({ id: userId }) } },
        { provide: Vfo1TourCalloutService, useValue: { claimsSlot$: () => of(false) } },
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

  it("puts the pill in the callout slot", () => {
    fixture.detectChanges();

    expect(pillInCallout()).not.toBeNull();
    expect(pills()).toHaveLength(1);
  });
});
