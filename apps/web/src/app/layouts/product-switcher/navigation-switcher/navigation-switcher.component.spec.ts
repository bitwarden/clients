import { signal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { ActivatedRoute, RouterModule } from "@angular/router";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject } from "rxjs";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { FakeGlobalStateProvider } from "@bitwarden/common/spec";
import {
  IconButtonModule,
  NavigationModule,
  PopoverAnchorForDirective,
  SideNavService,
} from "@bitwarden/components";
import { GlobalStateProvider } from "@bitwarden/state";
import { I18nPipe } from "@bitwarden/ui-common";
import { CoachmarkService, CoachmarkStepId } from "@bitwarden/vault";

import { ProductSwitcherItem, ProductSwitcherService } from "../shared/product-switcher.service";

import { NavigationProductSwitcherComponent } from "./navigation-switcher.component";

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: jest.fn().mockImplementation((query) => ({
    matches: true,
    media: query,
    onchange: null,
    addListener: jest.fn(), // deprecated
    removeListener: jest.fn(), // deprecated
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
    dispatchEvent: jest.fn(),
  })),
});

describe("NavigationProductSwitcherComponent", () => {
  let fixture: ComponentFixture<NavigationProductSwitcherComponent>;
  let productSwitcherService: MockProxy<ProductSwitcherService>;

  const mockProducts$ = new BehaviorSubject<{
    bento: ProductSwitcherItem[];
    other: ProductSwitcherItem[];
  }>({
    bento: [],
    other: [],
  });

  const activeStepId = signal<CoachmarkStepId | null>(null);
  const coachmarkService = {
    isStepActive: (stepId: CoachmarkStepId) => activeStepId() === stepId,
    getStepPosition: () => "right-start",
    getStepTitle: () => "",
    getStepDescription: () => "",
    getStepLearnMoreUrl: (): string | undefined => undefined,
    currentStepNumber: () => 1,
    totalSteps: () => 1,
  };

  beforeEach(async () => {
    productSwitcherService = mock<ProductSwitcherService>();
    productSwitcherService.products$ = mockProducts$;
    mockProducts$.next({ bento: [], other: [] });
    activeStepId.set(null);

    const fakeGlobalStateProvider = new FakeGlobalStateProvider();

    await TestBed.configureTestingModule({
      imports: [
        RouterModule,
        NavigationModule,
        IconButtonModule,
        I18nPipe,
        NavigationProductSwitcherComponent,
      ],
      providers: [
        { provide: ProductSwitcherService, useValue: productSwitcherService },
        { provide: CoachmarkService, useValue: coachmarkService },
        {
          provide: I18nService,
          useValue: mock<I18nService>(),
        },
        {
          provide: ActivatedRoute,
          useValue: mock<ActivatedRoute>(),
        },
        {
          provide: GlobalStateProvider,
          useValue: fakeGlobalStateProvider,
        },
      ],
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(NavigationProductSwitcherComponent);
    // SideNavService.open starts false (managed by LayoutComponent's ResizeObserver in a real
    // app). Set it to true so the switcher button renders the active product's name.
    TestBed.inject(SideNavService).open.set(true);
    fixture.detectChanges();
  });

  /** Products render inside the switcher's menu, which lives in a CDK overlay outside the fixture. */
  const openMenu = () => {
    (fixture.nativeElement.querySelector("button") as HTMLButtonElement).click();
    fixture.detectChanges();
  };
  const menuLinks = () =>
    Array.from(document.querySelectorAll<HTMLAnchorElement>(".cdk-overlay-container a"));

  afterEach(() => {
    document.querySelectorAll(".cdk-overlay-container").forEach((el) => el.remove());
  });

  describe("other products", () => {
    it("links to `marketingRoute`", () => {
      mockProducts$.next({
        bento: [],
        other: [
          {
            isActive: false,
            name: "Other Product",
            icon: "bwi-lock",
            marketingRoute: {
              route: "https://www.example.com/",
              external: true,
            },
          },
        ],
      });
      fixture.detectChanges();
      openMenu();

      expect(menuLinks()[0].getAttribute("href")).toBe("https://www.example.com/");
    });

    it("uses `otherProductOverrides` when available", () => {
      mockProducts$.next({
        bento: [],
        other: [
          {
            isActive: false,
            name: "Other Product",
            icon: "bwi-lock",
            marketingRoute: {
              route: "https://www.example.com/",
              external: true,
            },
            otherProductOverrides: { name: "Alternate name", supportingText: "Supporting Text" },
          },
        ],
      });
      fixture.detectChanges();
      openMenu();

      expect(menuLinks()[0].textContent!.trim().replace(/\s+/g, " ")).toBe(
        "Alternate name Supporting Text",
      );
    });
  });

  describe("available products", () => {
    beforeEach(() => {
      mockProducts$.next({
        bento: [
          { isActive: true, name: "Password Manager", icon: "bwi-lock", appRoute: "/vault" },
          { isActive: false, name: "Secret Manager", icon: "bwi-lock", appRoute: "/sm" },
        ],
        other: [],
      });
      fixture.detectChanges();
    });

    it("shows the active product on the switcher button", () => {
      expect(fixture.nativeElement.querySelector("button").textContent).toContain(
        "Password Manager",
      );
    });

    it("lists every product, linking to `appRoute` and marking the active one", () => {
      openMenu();

      const links = menuLinks();
      expect(links.map((link) => link.textContent!.trim())).toEqual([
        "Password Manager",
        "Secret Manager",
      ]);
      expect(links[0].getAttribute("href")).toBe("/vault");
      expect(links[0].getAttribute("aria-current")).toBe("page");
      expect(links[1].hasAttribute("aria-current")).toBe(false);
    });
  });

  describe("switch products coachmark", () => {
    const openAnchors = () =>
      fixture.debugElement
        .queryAll(By.directive(PopoverAnchorForDirective))
        .filter((el) => el.injector.get(PopoverAnchorForDirective).popoverOpen());

    beforeEach(() => {
      mockProducts$.next({
        bento: [
          { isActive: true, name: "Password Manager", icon: "bwi-lock" } as ProductSwitcherItem,
        ],
        other: [],
      });
      fixture.detectChanges();
    });

    it("opens on the switcher button when the switch products step is active", () => {
      activeStepId.set("switchProducts");
      fixture.detectChanges();

      expect(openAnchors().map((el) => el.name)).toEqual(["button"]);
    });

    it("stays closed while another step is active", () => {
      activeStepId.set("vaultList");
      fixture.detectChanges();

      expect(openAnchors()).toEqual([]);
    });
  });
});
