import { CUSTOM_ELEMENTS_SCHEMA } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock } from "jest-mock-extended";
import { of } from "rxjs";

import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { FakeGlobalStateProvider } from "@bitwarden/common/spec";
import { NavigationModule, SideNavService } from "@bitwarden/components";
import { GlobalStateProvider } from "@bitwarden/state";
import { VaultTourCalloutComponent } from "@bitwarden/vault";

import { AccountSwitcherV2Component } from "../../auth/components/account-switcher/account-switcher-v2.component";
import { DesktopPremiumTrialCardComponent } from "../../billing/components/desktop-premium-trial-card.component";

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
  let sideNavService: SideNavService;

  const cards = () => fixture.nativeElement.querySelectorAll("app-desktop-premium-trial-card");

  beforeEach(async () => {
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
      ],
    })
      .overrideComponent(DesktopSideNavComponent, {
        remove: {
          imports: [
            AccountSwitcherV2Component,
            DesktopPremiumTrialCardComponent,
            VaultTourCalloutComponent,
          ],
        },
        add: { schemas: [CUSTOM_ELEMENTS_SCHEMA] },
      })
      .compileComponents();

    // The side nav only renders the slots the trial card goes in while it is expanded.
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

  // The two versions of the side nav render different slots. A card in the wrong one is not shown.
  it("puts the trial card in the footer of the current side nav", () => {
    expect(
      fixture.nativeElement.querySelector("app-desktop-premium-trial-card[slot=footer]"),
    ).not.toBeNull();
    expect(cards()).toHaveLength(1);
  });

  it("puts the trial card in the callout slot of the redesigned side nav", () => {
    sideNavService.version.set("vfo1");
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector("[data-footer] app-desktop-premium-trial-card"),
    ).not.toBeNull();
    expect(cards()).toHaveLength(1);
  });

  it.skip("passes variant to bit-side-nav", () => {
    fixture.componentRef.setInput("variant", "secondary");
    fixture.detectChanges();

    const compiled = fixture.nativeElement;
    const sideNavElement = compiled.querySelector("bit-side-nav");

    expect(sideNavElement.getAttribute("ng-reflect-variant")).toBe("secondary");
  });
});
