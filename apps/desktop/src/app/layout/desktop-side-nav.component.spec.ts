import { CUSTOM_ELEMENTS_SCHEMA } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock } from "jest-mock-extended";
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
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { FakeGlobalStateProvider } from "@bitwarden/common/spec";
import { NavigationModule, SideNavService } from "@bitwarden/components";
import { GlobalStateProvider } from "@bitwarden/state";

import { AccountSwitcherV2Component } from "../../auth/components/account-switcher/account-switcher-v2.component";

import { DesktopSideNavComponent } from "./desktop-side-nav.component";

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: jest.fn().mockImplementation((query) => ({
    matches: true,
    media: query,
    onchange: null,
    addListener: jest.fn(),
    removeListener: jest.fn(),
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
    dispatchEvent: jest.fn(),
  })),
});

describe("DesktopSideNavComponent", () => {
  let component: DesktopSideNavComponent;
  let fixture: ComponentFixture<DesktopSideNavComponent>;

  const fakeGlobalStateProvider = new FakeGlobalStateProvider();
  let premiumTrial$: BehaviorSubject<PremiumTrial | null>;
  let sideNavService: SideNavService;

  const chips = () => fixture.nativeElement.querySelectorAll("app-premium-trial-chip");
  const chip = () => fixture.nativeElement.querySelector("app-premium-trial-chip");

  beforeEach(async () => {
    premiumTrial$ = new BehaviorSubject<PremiumTrial | null>(null);
    const configService = mock<ConfigService>();
    configService.getFeatureFlag$.mockReturnValue(of(false));

    await TestBed.configureTestingModule({
      imports: [DesktopSideNavComponent, NavigationModule],
      providers: [
        {
          provide: I18nService,
          useValue: mock<I18nService>(),
        },
        {
          provide: GlobalStateProvider,
          useValue: fakeGlobalStateProvider,
        },
        {
          provide: ConfigService,
          useValue: configService,
        },
        { provide: AccountService, useValue: { activeAccount$: of({ id: "user-1" }) } },
        // The side nav asks the prompt service whether the chip has anything to show.
        {
          provide: PremiumTrialEndPromptService,
          useValue: { chipVisible$: () => premiumTrial$.pipe(map((trial) => trial != null)) },
        },
      ],
    })
      .overrideComponent(DesktopSideNavComponent, {
        remove: { imports: [AccountSwitcherV2Component, PremiumTrialChipComponent] },
        add: { schemas: [CUSTOM_ELEMENTS_SCHEMA] },
      })
      .compileComponents();

    // The side nav only renders the slots the trial chip goes in while it is expanded.
    sideNavService = TestBed.inject(SideNavService);
    sideNavService.userCollapsePreference.set("open");
    sideNavService.open.set(true);
    sideNavService.version.set("default");

    fixture = TestBed.createComponent(DesktopSideNavComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it("creates component", () => {
    expect(component).toBeTruthy();
  });

  it("renders bit-side-nav component", () => {
    const compiled = fixture.nativeElement;
    const sideNavElement = compiled.querySelector("bit-side-nav");

    expect(sideNavElement).toBeTruthy();
  });

  it("uses primary variant by default", () => {
    expect(component.variant()).toBe("primary");
  });

  it("accepts variant input", () => {
    fixture.componentRef.setInput("variant", "secondary");
    fixture.detectChanges();

    expect(component.variant()).toBe("secondary");
  });

  // The side nav hides its footer when the footer is empty. An element that is always present
  // would keep the footer, and its border, on screen for every user.
  it("adds nothing to the footer for a user who was not given a trial", () => {
    expect(chip()).toBeNull();
  });

  it("shows the trial chip during a trial", () => {
    premiumTrial$.next({ status: PremiumTrialStatus.Active, daysRemaining: 25 } as PremiumTrial);
    fixture.detectChanges();

    expect(chip()).not.toBeNull();
  });

  // The two versions of the side nav render different slots. A chip in the wrong one is not shown.
  it("puts the chip in the footer of the current side nav", () => {
    premiumTrial$.next({ status: PremiumTrialStatus.Active, daysRemaining: 25 } as PremiumTrial);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector(
        "[data-testid=premium-trial-chip-footer] app-premium-trial-chip",
      ),
    ).not.toBeNull();
    expect(chips()).toHaveLength(1);
  });

  it("puts the chip in the callout slot of the redesigned side nav", () => {
    sideNavService.version.set("vfo1");
    premiumTrial$.next({ status: PremiumTrialStatus.Active, daysRemaining: 25 } as PremiumTrial);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector("[data-footer] app-premium-trial-chip"),
    ).not.toBeNull();
    expect(chips()).toHaveLength(1);
  });

  it("keeps the chip while an ended trial still wants attention", () => {
    premiumTrial$.next({ status: PremiumTrialStatus.Ended } as PremiumTrial);
    fixture.detectChanges();

    expect(chip()).not.toBeNull();
  });

  it.skip("passes variant to bit-side-nav", () => {
    fixture.componentRef.setInput("variant", "secondary");
    fixture.detectChanges();

    const compiled = fixture.nativeElement;
    const sideNavElement = compiled.querySelector("bit-side-nav");

    expect(sideNavElement.getAttribute("ng-reflect-variant")).toBe("secondary");
  });
});
