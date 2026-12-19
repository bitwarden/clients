import { ChangeDetectionStrategy, Component, CUSTOM_ELEMENTS_SCHEMA } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { Router, RouterModule } from "@angular/router";
import { mock } from "jest-mock-extended";
import { BehaviorSubject, of, Subject } from "rxjs";

import { CollectionService } from "@bitwarden/admin-console/common";
import { PremiumTrialEndPromptService } from "@bitwarden/angular/billing/components/premium-trial";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { PremiumUpgradeNudgeService } from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";
import { SubscriptionPricingServiceAbstraction } from "@bitwarden/common/billing/abstractions/subscription-pricing.service.abstraction";
import { DeviceType } from "@bitwarden/common/enums";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { FakeGlobalStateProvider } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherArchiveService } from "@bitwarden/common/vault/abstractions/cipher-archive.service";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import {
  DialogService,
  LayoutComponent,
  NavigationModule,
  SideNavService,
} from "@bitwarden/components";
import { SendPolicyService } from "@bitwarden/send-ui";
import { GlobalStateProvider } from "@bitwarden/state";
import {
  PinnedSharedFoldersService,
  CoachmarkService,
  VaultNavItemType,
  VaultNavService,
  VaultsNavViewModel,
  VaultTourCalloutComponent,
} from "@bitwarden/vault";

import { AccountSwitcherV2Component } from "../../auth/components/account-switcher/account-switcher-v2.component";
import { SettingsNavComponent } from "../accounts/settings/settings-nav.component";
import { SendFiltersNavComponent } from "../tools/send/send-filters-nav.component";

import { DesktopLayoutComponent } from "./desktop-layout.component";
import { DesktopSideNavComponent } from "./desktop-side-nav.component";

// Mock the child component to isolate DesktopLayoutComponent testing
@Component({
  selector: "app-send-filters-nav",
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class MockSendFiltersNavComponent {}

@Component({
  selector: "app-settings-nav",
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class MockSettingsNavComponent {}

// Mock ResizeObserver
global.ResizeObserver = class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
};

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

describe("DesktopLayoutComponent", () => {
  let component: DesktopLayoutComponent;
  let fixture: ComponentFixture<DesktopLayoutComponent>;
  let router: Router;

  const userId = "user-id" as UserId;
  const fakeGlobalStateProvider = new FakeGlobalStateProvider();

  const viewModel$ = new BehaviorSubject<VaultsNavViewModel>({
    vaults: [
      {
        id: userId,
        label: "myVault",
        color: "brand",
        icon: "bwi-user",
        type: VaultNavItemType.Personal,
        enabled: true,
      },
      {
        id: "org-id",
        label: "Acme",
        color: "purple",
        icon: "bwi-business",
        type: VaultNavItemType.Organization,
        enabled: true,
      },
    ],
    organizationDataOwnership: false,
  });
  const canArchive$ = new BehaviorSubject<boolean>(true);
  const archivedCiphers$ = new BehaviorSubject<unknown[]>([]);

  const i18nService = mock<I18nService>();
  const vaultNavService = mock<VaultNavService>();
  const cipherArchiveService = mock<CipherArchiveService>();
  const premiumUpgradePromptService = mock<PremiumUpgradePromptService>();
  const platformUtilsService = mock<PlatformUtilsService>();

  /** Whether the layout was told to draw its rounded top-left corner. */
  const rounded = (f: ComponentFixture<DesktopLayoutComponent>) =>
    f.debugElement.query(By.directive(LayoutComponent)).componentInstance.rounded();

  /** Trimmed text of every rendered nav item, group, and section heading, in document order. */
  const navText = () =>
    Array.from(
      fixture.nativeElement.querySelectorAll("bit-nav-item, bit-nav-group, bit-nav-section"),
    )
      .map((el) => {
        const element = el as HTMLElement;
        // Sections render their heading as a sibling of the projected items, so read the heading directly.
        if (element.tagName.toLowerCase() === "bit-nav-section") {
          return element.querySelector("[id^='bit-nav-section-']")?.textContent?.trim();
        }
        // A group composes its own row from a nav item; the group already reports that text.
        if (element.parentElement?.tagName.toLowerCase() === "bit-nav-group") {
          return undefined;
        }
        return element.textContent?.trim().split("\n")[0].trim();
      })
      .filter((text) => text !== undefined);

  beforeEach(async () => {
    jest.clearAllMocks();
    canArchive$.next(true);
    archivedCiphers$.next([]);

    const configService = mock<ConfigService>();
    configService.getFeatureFlag$.mockReturnValue(of(false));

    i18nService.t.mockImplementation((key: string) => key);
    platformUtilsService.getDevice.mockReturnValue(DeviceType.MacOsDesktop);
    cipherArchiveService.userCanArchive$.mockReturnValue(canArchive$);
    cipherArchiveService.archivedCiphers$.mockReturnValue(archivedCiphers$ as any);
    vaultNavService.viewModel$.mockReturnValue(viewModel$);

    await TestBed.configureTestingModule({
      imports: [DesktopLayoutComponent, RouterModule.forRoot([]), NavigationModule],
      providers: [
        { provide: I18nService, useValue: i18nService },
        // Opens a dialog when a reverse Premium trial ends.
        {
          provide: PremiumTrialEndPromptService,
          useValue: { promptWhenTrialEnds$: new Subject<void>(), chipVisible$: () => of(false) },
        },
        { provide: GlobalStateProvider, useValue: fakeGlobalStateProvider },
        { provide: DialogService, useValue: mock<DialogService>() },
        { provide: SendPolicyService, useValue: { disableSend$: of(false) } },
        { provide: ConfigService, useValue: configService },
        { provide: VaultNavService, useValue: vaultNavService },
        {
          provide: OrganizationService,
          useValue: mock<OrganizationService>({ organizations$: () => of([]) }),
        },
        {
          provide: CollectionService,
          useValue: mock<CollectionService>({ decryptedCollections$: () => of([]) }),
        },
        {
          // Nothing pinned and the hint dismissed, so the nav's Pinned section stays out of these tests.
          provide: PinnedSharedFoldersService,
          useValue: mock<PinnedSharedFoldersService>({
            pinnedIds$: () => of([]),
            emptyStateDismissed$: () => of(true),
          }),
        },
        { provide: AccountService, useValue: { activeAccount$: of({ id: userId }) } },
        // The side nav asks whether the user was given a reverse Premium trial.
        {
          provide: BillingAccountProfileStateService,
          useValue: { premiumTrial$: () => of(null) },
        },
        { provide: CipherArchiveService, useValue: cipherArchiveService },
        { provide: PremiumUpgradePromptService, useValue: premiumUpgradePromptService },
        { provide: PremiumUpgradeNudgeService, useValue: mock<PremiumUpgradeNudgeService>() },
        {
          provide: SubscriptionPricingServiceAbstraction,
          useValue: { getPersonalSubscriptionPricingTiers$: () => of([]) },
        },
        { provide: PlatformUtilsService, useValue: platformUtilsService },
        {
          provide: CoachmarkService,
          useValue: {
            isStepActive: () => false,
            isRunning: () => false,
            getStepPosition: () => "right-center",
            getStepTitle: () => "",
            getStepDescription: () => "",
            getStepLearnMoreUrl: (): string | undefined => undefined,
            currentStepNumber: () => 0,
            totalSteps: () => 0,
          },
        },
      ],
    })
      .overrideComponent(DesktopLayoutComponent, {
        remove: { imports: [SendFiltersNavComponent, SettingsNavComponent] },
        add: { imports: [MockSendFiltersNavComponent, MockSettingsNavComponent] },
      })
      .overrideComponent(DesktopSideNavComponent, {
        remove: { imports: [AccountSwitcherV2Component, VaultTourCalloutComponent] },
        add: { schemas: [CUSTOM_ELEMENTS_SCHEMA] },
      })
      .compileComponents();

    router = TestBed.inject(Router);
    jest.spyOn(router, "navigate").mockResolvedValue(true);

    // Nav items only render their text when the side nav is expanded. The layout's
    // ResizeObserver is stubbed out, so it measures a zero-width container and would
    // collapse the nav on the next change detection without an explicit preference.
    const sideNavService = TestBed.inject(SideNavService);
    sideNavService.userCollapsePreference.set("open");
    sideNavService.open.set(true);

    fixture = TestBed.createComponent(DesktopLayoutComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it("creates component", () => {
    expect(component).toBeTruthy();
  });

  it("renders bit-layout component", () => {
    const compiled = fixture.nativeElement;
    const layoutElement = compiled.querySelector("bit-layout");

    expect(layoutElement).toBeTruthy();
  });

  it("supports content projection for side-nav", () => {
    const compiled = fixture.nativeElement;
    const ngContent = compiled.querySelectorAll("ng-content");

    expect(ngContent).toBeTruthy();
  });

  it("renders the vault, tools, and manage sections", () => {
    expect(navText()).toEqual([
      "allItems",
      "vaults",
      "myVault",
      "Acme",
      "tools",
      "generator",
      "exportNoun",
      "manage",
      "myFolders",
      "archiveNoun",
      "trash",
    ]);
  });

  it("places the settings nav after Manage", () => {
    const settingsNav = fixture.nativeElement.querySelector("app-settings-nav");
    const manageSection = settingsNav.previousElementSibling as HTMLElement;

    expect(manageSection.tagName.toLowerCase()).toBe("bit-nav-section");
    expect(manageSection.querySelector("vault-manage-nav")).toBeTruthy();
  });

  it("keeps Send in Tools", () => {
    expect(fixture.nativeElement.querySelector("app-send-filters-nav")).toBeTruthy();
  });

  it("watches for reverse Premium trial prompts until it is destroyed", () => {
    const prompts$ = TestBed.inject(PremiumTrialEndPromptService)
      .promptWhenTrialEnds$ as Subject<void>;
    expect(prompts$.observed).toBe(true);

    fixture.destroy();

    expect(prompts$.observed).toBe(false);
  });

  it("rounds the layout on macOS", () => {
    expect(rounded(fixture)).toBe(true);
  });

  it.each([DeviceType.WindowsDesktop, DeviceType.LinuxDesktop])(
    "does not round the layout on device type %i",
    (deviceType) => {
      platformUtilsService.getDevice.mockReturnValue(deviceType);

      const nonMacFixture = TestBed.createComponent(DesktopLayoutComponent);
      nonMacFixture.detectChanges();

      expect(rounded(nonMacFixture)).toBe(false);
    },
  );
});
