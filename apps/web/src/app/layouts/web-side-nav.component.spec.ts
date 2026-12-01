import { ChangeDetectionStrategy, Component, NO_ERRORS_SCHEMA, signal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { BehaviorSubject, map, of } from "rxjs";

import {
  PremiumTrialChipComponent,
  PremiumTrialEndPromptService,
} from "@bitwarden/angular/billing/components/premium-trial";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import {
  PremiumTrial,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { UserId } from "@bitwarden/common/types/guid";
import { NavigationModule, SideNavService } from "@bitwarden/components";
import { Vfo1TourCalloutService, VaultTourCalloutComponent } from "@bitwarden/vault";

import { UpgradeCalloutComponent } from "../billing/individual/upgrade/upgrade-nav-button/upgrade-callout/upgrade-callout.component";

import { AccountMenuComponent } from "./header/account-menu.component";
import { ProductSwitcherModule } from "./product-switcher/product-switcher.module";
import { ProductSwitcherService } from "./product-switcher/shared/product-switcher.service";
import { WebSideNavComponent } from "./web-side-nav.component";

@Component({
  selector: "app-premium-trial-chip",
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class StubPremiumTrialChipComponent {}

/** Renders the two slots the trial chip can go in, marked so a test can tell them apart. */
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
  let premiumTrial$: BehaviorSubject<PremiumTrial | null>;

  const version = signal<"default" | "vfo1">("default");

  const chips = () => fixture.nativeElement.querySelectorAll("app-premium-trial-chip");
  const chip = () => fixture.nativeElement.querySelector("app-premium-trial-chip");
  const chipIn = (slot: "footer" | "callout") =>
    fixture.nativeElement.querySelector(`[data-slot=${slot}] app-premium-trial-chip`);

  beforeEach(async () => {
    premiumTrial$ = new BehaviorSubject<PremiumTrial | null>(null);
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
        // The side nav asks the prompt service whether the chip has anything to show.
        {
          provide: PremiumTrialEndPromptService,
          useValue: { chipVisible$: () => premiumTrial$.pipe(map((trial) => trial != null)) },
        },
      ],
    })
      .overrideComponent(WebSideNavComponent, {
        remove: {
          imports: [
            AccountMenuComponent,
            NavigationModule,
            PremiumTrialChipComponent,
            ProductSwitcherModule,
            UpgradeCalloutComponent,
            VaultTourCalloutComponent,
          ],
        },
        add: {
          imports: [StubSideNavComponent, StubPremiumTrialChipComponent],
          // The product switcher, account menu and callouts are not under test.
          schemas: [NO_ERRORS_SCHEMA],
        },
      })
      .compileComponents();

    fixture = TestBed.createComponent(WebSideNavComponent);
  });

  // The side nav hides its footer when the footer is empty. An element that is always present
  // would keep the footer, and its border, on screen for every user.
  it("adds nothing to the footer for a user who was not given a trial", () => {
    fixture.detectChanges();

    expect(chip()).toBeNull();
  });

  it("shows the trial chip during a trial", () => {
    premiumTrial$.next({
      status: PremiumTrialStatus.Active,
      daysRemaining: 25,
    } as PremiumTrial);
    fixture.detectChanges();

    expect(chip()).not.toBeNull();
  });

  // The two versions of the side nav render different slots. A chip in the wrong one is not shown.
  it("puts the chip in the footer of the current side nav", () => {
    premiumTrial$.next({ status: PremiumTrialStatus.Active, daysRemaining: 25 } as PremiumTrial);
    fixture.detectChanges();

    expect(chipIn("footer")).not.toBeNull();
    expect(chips()).toHaveLength(1);
  });

  it("puts the chip in the callout slot of the redesigned side nav", () => {
    version.set("vfo1");
    premiumTrial$.next({ status: PremiumTrialStatus.Active, daysRemaining: 25 } as PremiumTrial);
    fixture.detectChanges();

    expect(chipIn("callout")).not.toBeNull();
    expect(chips()).toHaveLength(1);
  });

  it("keeps the chip while an ended trial still wants attention", () => {
    premiumTrial$.next({ status: PremiumTrialStatus.Ended } as PremiumTrial);
    fixture.detectChanges();

    expect(chip()).not.toBeNull();
  });
});
