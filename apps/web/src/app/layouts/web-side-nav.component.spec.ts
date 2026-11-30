import { ChangeDetectionStrategy, Component, NO_ERRORS_SCHEMA } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { PremiumTrialChipComponent } from "@bitwarden/angular/billing/components/premium-trial";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import {
  BillingAccountProfileStateService,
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

/** Renders only the callout slot, which is where the side nav puts the trial chip. */
@Component({
  selector: "bit-side-nav",
  template: `<ng-content select="[slot=callout]"></ng-content>`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class StubSideNavComponent {}

describe("WebSideNavComponent", () => {
  const userId = "user-1" as UserId;
  let fixture: ComponentFixture<WebSideNavComponent>;
  let premiumTrial$: BehaviorSubject<PremiumTrial | null>;

  const chip = () => fixture.nativeElement.querySelector("app-premium-trial-chip");

  beforeEach(async () => {
    premiumTrial$ = new BehaviorSubject<PremiumTrial | null>(null);

    await TestBed.configureTestingModule({
      imports: [WebSideNavComponent],
      providers: [
        { provide: SideNavService, useValue: { version: () => "default", open: () => true } },
        {
          provide: ProductSwitcherService,
          useValue: { shouldShowPremiumUpgradeButton$: of(false) },
        },
        { provide: AccountService, useValue: { activeAccount$: of({ id: userId }) } },
        { provide: Vfo1TourCalloutService, useValue: { claimsSlot$: () => of(false) } },
        { provide: ConfigService, useValue: { getFeatureFlag$: () => of(false) } },
        {
          provide: BillingAccountProfileStateService,
          useValue: mock<BillingAccountProfileStateService>({
            premiumTrial$: () => premiumTrial$,
          }),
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

  it("keeps the chip after the trial has ended", () => {
    premiumTrial$.next({ status: PremiumTrialStatus.Ended } as PremiumTrial);
    fixture.detectChanges();

    expect(chip()).not.toBeNull();
  });
});
