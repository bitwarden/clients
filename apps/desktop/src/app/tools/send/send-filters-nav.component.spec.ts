import { ChangeDetectionStrategy, Component } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { Router, provideRouter } from "@angular/router";
import { RouterTestingHarness } from "@angular/router/testing";
import { BehaviorSubject, of } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions";
import { PremiumUpgradeNudgeService } from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { FakeGlobalStateProvider } from "@bitwarden/common/spec";
import { SendType } from "@bitwarden/common/tools/send/types/send-type";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import { NavigationModule } from "@bitwarden/components";
import {
  FILE_SEND_NUDGE_OPTIONS,
  SendListFiltersService,
  SendPolicyService,
} from "@bitwarden/send-ui";
import { GlobalStateProvider } from "@bitwarden/state";

import { SendFiltersNavComponent } from "./send-filters-nav.component";

@Component({ template: "", changeDetection: ChangeDetectionStrategy.OnPush })
class DummyComponent {}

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

describe("SendFiltersNavComponent", () => {
  let component: SendFiltersNavComponent;
  let fixture: ComponentFixture<SendFiltersNavComponent>;
  let harness: RouterTestingHarness;
  let filterFormValueSubject: BehaviorSubject<{ sendType: SendType | null }>;
  let mockSendListFiltersService: Partial<SendListFiltersService>;
  let mockSendPolicyService: Partial<SendPolicyService>;
  let mockConfigService: Partial<ConfigService>;
  const allowedSendTypes = new BehaviorSubject<SendType[]>([
    SendType.Text,
    SendType.File,
    SendType.Item,
  ]);
  const vfo1FoudationFF = new BehaviorSubject<boolean>(false);
  const upgradePathsFF = new BehaviorSubject<boolean>(false);
  let mockNudgeService: { hasPremiumOrShowUpgradeNudge: jest.Mock };

  const fakeGlobalStateProvider = new FakeGlobalStateProvider();

  beforeEach(async () => {
    filterFormValueSubject = new BehaviorSubject<{ sendType: SendType | null }>({
      sendType: null,
    });

    mockSendListFiltersService = {
      filterForm: {
        value: { sendType: null },
        valueChanges: filterFormValueSubject.asObservable(),
        patchValue: jest.fn((value) => {
          mockSendListFiltersService.filterForm.value = {
            ...mockSendListFiltersService.filterForm.value,
            ...value,
          };
          filterFormValueSubject.next(mockSendListFiltersService.filterForm.value);
        }),
      } as any,
      filters$: filterFormValueSubject.asObservable(),
    };

    // Reset allowed Send types and feature flag for every test
    allowedSendTypes.next([SendType.Text, SendType.File, SendType.Item]);
    vfo1FoudationFF.next(false);
    upgradePathsFF.next(false);
    mockNudgeService = { hasPremiumOrShowUpgradeNudge: jest.fn().mockResolvedValue(false) };
    mockSendPolicyService = {
      allowedSendTypes$: allowedSendTypes,
    };
    mockConfigService = {
      getFeatureFlag$: jest.fn((flag: FeatureFlag) =>
        flag === FeatureFlag.PM42214_FeatureBasedUpgradePaths ? upgradePathsFF : vfo1FoudationFF,
      ),
    };

    await TestBed.configureTestingModule({
      imports: [SendFiltersNavComponent, NavigationModule],
      providers: [
        provideRouter([
          { path: "vault", component: DummyComponent },
          { path: "send", component: DummyComponent },
        ]),
        { provide: ConfigService, useValue: { getFeatureFlag$: () => of(false) } },
        {
          provide: SendListFiltersService,
          useValue: mockSendListFiltersService,
        },
        {
          provide: I18nService,
          useValue: {
            t: jest.fn((key) => key),
          },
        },
        {
          provide: GlobalStateProvider,
          useValue: fakeGlobalStateProvider,
        },
        { provide: PremiumUpgradeNudgeService, useFactory: () => mockNudgeService },
        {
          provide: PremiumUpgradePromptService,
          useValue: { promptForPremium: jest.fn() },
        },
        {
          provide: BillingAccountProfileStateService,
          useValue: {
            hasPremiumFromAnySource$: jest.fn().mockReturnValue(new BehaviorSubject(false)),
          },
        },
        {
          provide: AccountService,
          useValue: { activeAccount$: new BehaviorSubject({ id: "test-user-id" }) },
        },
        {
          provide: SendPolicyService,
          useValue: mockSendPolicyService,
        },
        {
          provide: ConfigService,
          useValue: mockConfigService,
        },
      ],
    }).compileComponents();

    // Create harness and navigate to initial route
    harness = await RouterTestingHarness.create("/vault");

    // Create the component fixture separately (not a routed component)
    fixture = TestBed.createComponent(SendFiltersNavComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it("creates component", () => {
    expect(component).toBeTruthy();
  });

  it("renders bit-nav-group with Send icon and text", () => {
    const compiled = fixture.nativeElement;
    const navGroup = compiled.querySelector("bit-nav-group");

    expect(navGroup).toBeTruthy();
    expect(navGroup.getAttribute("icon")).toBe("bwi-send");
  });

  it("component exposes SendType enum for template", () => {
    expect(component["SendType"]).toBe(SendType);
  });

  describe("isSendRouteActive", () => {
    it("returns true when on /send route", async () => {
      await harness.navigateByUrl("/send");
      fixture.detectChanges();

      expect(component["isSendRouteActive"]()).toBe(true);
    });

    it("returns false when not on /send route", () => {
      expect(component["isSendRouteActive"]()).toBe(false);
    });
  });

  describe("activeSendType", () => {
    it("returns the active send type when on send route and filter type is set", async () => {
      await harness.navigateByUrl("/send");
      mockSendListFiltersService.filterForm.value = { sendType: SendType.Text };
      filterFormValueSubject.next({ sendType: SendType.Text });
      fixture.detectChanges();

      expect(component["activeSendType"]()).toBe(SendType.Text);
    });

    it("returns undefined when not on send route", () => {
      mockSendListFiltersService.filterForm.value = { sendType: SendType.Text };
      filterFormValueSubject.next({ sendType: SendType.Text });
      fixture.detectChanges();

      expect(component["activeSendType"]()).toBeUndefined();
    });

    it("returns null when on send route but no type is selected", async () => {
      await harness.navigateByUrl("/send");
      mockSendListFiltersService.filterForm.value = { sendType: null };
      filterFormValueSubject.next({ sendType: null });
      fixture.detectChanges();

      expect(component["activeSendType"]()).toBeNull();
    });
  });

  describe("selectTypeAndNavigate", () => {
    it("clears the sendType filter when called with no parameter", async () => {
      await component["selectTypeAndNavigate"]();

      expect(mockSendListFiltersService.filterForm.patchValue).toHaveBeenCalledWith({
        sendType: null,
      });
    });

    it("updates filter form with Text type", async () => {
      await component["selectTypeAndNavigate"](SendType.Text);

      expect(mockSendListFiltersService.filterForm.patchValue).toHaveBeenCalledWith({
        sendType: SendType.Text,
      });
    });

    it("updates filter form with File type", async () => {
      await component["selectTypeAndNavigate"](SendType.File);

      expect(mockSendListFiltersService.filterForm.patchValue).toHaveBeenCalledWith({
        sendType: SendType.File,
      });
    });

    it("navigates to /send when not on send route", async () => {
      expect(harness.routeNativeElement?.textContent).toBeDefined();

      await component["selectTypeAndNavigate"](SendType.Text);

      const currentUrl = TestBed.inject(Router).url;
      expect(currentUrl).toBe("/send");
      expect(mockSendListFiltersService.filterForm.patchValue).toHaveBeenCalledWith({
        sendType: SendType.Text,
      });
    });

    it("does not navigate when already on send route (component is reactive)", async () => {
      await harness.navigateByUrl("/send");
      const router = TestBed.inject(Router);
      const navigateSpy = jest.spyOn(router, "navigate");

      await component["selectTypeAndNavigate"](SendType.Text);

      expect(navigateSpy).not.toHaveBeenCalled();
      expect(mockSendListFiltersService.filterForm.patchValue).toHaveBeenCalledWith({
        sendType: SendType.Text,
      });
    });

    it("navigates when clearing filter from different route", async () => {
      await component["selectTypeAndNavigate"](); // No parameter = clear filter

      const currentUrl = TestBed.inject(Router).url;
      expect(currentUrl).toBe("/send");
      expect(mockSendListFiltersService.filterForm.patchValue).toHaveBeenCalledWith({
        sendType: null,
      });
    });
  });

  it("shows Send nav item instead of group when Send type is restricted by policy to a single type", async () => {
    expect(fixture.debugElement.children.length).toEqual(1);
    expect(fixture.debugElement.children[0].name).toEqual("bit-nav-group");
    expect(fixture.debugElement.children[0].attributes["icon"]).toEqual("bwi-send");

    allowedSendTypes.next([SendType.Text]);
    fixture.detectChanges();

    expect(fixture.debugElement.children.length).toEqual(1);
    expect(fixture.debugElement.children[0].name).toEqual("bit-nav-item");
    expect(fixture.debugElement.children[0].attributes["icon"]).toEqual("bwi-send");
  });

  it("shows Send nav item instead of group when VFO1Foundation feature flag is enabled", async () => {
    expect(fixture.debugElement.children.length).toEqual(1);
    expect(fixture.debugElement.children[0].name).toEqual("bit-nav-group");
    expect(fixture.debugElement.children[0].attributes["icon"]).toEqual("bwi-send");

    vfo1FoudationFF.next(true);
    fixture.detectChanges();

    expect(fixture.debugElement.children.length).toEqual(1);
    expect(fixture.debugElement.children[0].name).toEqual("bit-nav-item");
    expect(fixture.debugElement.children[0].attributes["icon"]).toEqual("bwi-send");
  });

  describe("File filter upgrade nudge", () => {
    it("shows the nudge instead of selecting the filter when it reports no premium", async () => {
      upgradePathsFF.next(true);
      fixture.detectChanges();

      await component["selectTypeAndNavigate"](SendType.File);

      expect(mockNudgeService.hasPremiumOrShowUpgradeNudge).toHaveBeenCalledWith(
        FILE_SEND_NUDGE_OPTIONS,
      );
      expect(mockSendListFiltersService.filterForm.patchValue).not.toHaveBeenCalled();
    });

    it("selects the filter when the nudge reports the user can proceed", async () => {
      upgradePathsFF.next(true);
      mockNudgeService.hasPremiumOrShowUpgradeNudge.mockResolvedValue(true);
      fixture.detectChanges();

      await component["selectTypeAndNavigate"](SendType.File);

      expect(mockSendListFiltersService.filterForm.patchValue).toHaveBeenCalledWith({
        sendType: SendType.File,
      });
    });

    it("selects the filter without the nudge when the flag is off", async () => {
      await component["selectTypeAndNavigate"](SendType.File);

      expect(mockNudgeService.hasPremiumOrShowUpgradeNudge).not.toHaveBeenCalled();
      expect(mockSendListFiltersService.filterForm.patchValue).toHaveBeenCalledWith({
        sendType: SendType.File,
      });
    });
  });
});
