import { Component, Input } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { ActivatedRoute } from "@angular/router";
import { mock } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { AccountService, Account } from "@bitwarden/common/auth/abstractions/account.service";
import { BadgeSettingsServiceAbstraction } from "@bitwarden/common/autofill/services/badge-settings.service";
import { DomainSettingsService } from "@bitwarden/common/autofill/services/domain-settings.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions";
import { AnimationControlService } from "@bitwarden/common/platform/abstractions/animation-control.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { MessagingService } from "@bitwarden/common/platform/abstractions/messaging.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { ThemeType } from "@bitwarden/common/platform/enums";
import { ThemeStateService } from "@bitwarden/common/platform/theming/theme-state.service";
import { VaultSettingsService } from "@bitwarden/common/vault/abstractions/vault-settings/vault-settings.service";
import { VaultCopyButtonsService } from "@bitwarden/vault";

import { PopupCompactModeService } from "../../../platform/popup/layout/popup-compact-mode.service";
import { PopupHeaderComponent } from "../../../platform/popup/layout/popup-header.component";
import { PopupPageComponent } from "../../../platform/popup/layout/popup-page.component";
import { PopupSizeService } from "../../../platform/popup/layout/popup-size.service";
import { VaultQuickFilterSettingsService } from "../services/vault-quick-filter-settings.service";

import { AppearanceComponent } from "./appearance.component";

// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  selector: "popup-header",
  template: `<ng-content></ng-content>`,
})
class MockPopupHeaderComponent {
  // FIXME(https://bitwarden.atlassian.net/browse/CL-903): Migrate to Signals
  // eslint-disable-next-line @angular-eslint/prefer-signals
  @Input() pageTitle: string;
  // FIXME(https://bitwarden.atlassian.net/browse/CL-903): Migrate to Signals
  // eslint-disable-next-line @angular-eslint/prefer-signals
  @Input() backAction: () => void;
}

// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  selector: "popup-page",
  template: `<ng-content></ng-content>`,
})
class MockPopupPageComponent {
  // FIXME(https://bitwarden.atlassian.net/browse/CL-903): Migrate to Signals
  // eslint-disable-next-line @angular-eslint/prefer-signals
  @Input() loading: boolean;
}

describe("AppearanceComponent", () => {
  let component: AppearanceComponent;
  let fixture: ComponentFixture<AppearanceComponent>;
  let routeFragment: string | null;

  const showFavicons$ = new BehaviorSubject<boolean>(true);
  const enableBadgeCounter$ = new BehaviorSubject<boolean>(true);
  const selectedTheme$ = new BehaviorSubject<ThemeType>(ThemeType.Light);
  const enableRoutingAnimation$ = new BehaviorSubject<boolean>(true);
  const enableCompactMode$ = new BehaviorSubject<boolean>(false);
  const showQuickCopyActions$ = new BehaviorSubject<boolean>(false);
  const showQuickFilters$ = new BehaviorSubject<boolean>(false);
  const quickFiltersAvailable$ = new BehaviorSubject<boolean>(true);
  const quickFiltersIsNew$ = new BehaviorSubject<boolean>(true);
  const markSeen = jest.fn().mockResolvedValue(undefined);
  const hasPremiumFromAnySource$ = new BehaviorSubject<boolean>(false);
  const setSelectedTheme = jest.fn().mockResolvedValue(undefined);
  const setShowFavicons = jest.fn().mockResolvedValue(undefined);
  const setEnableBadgeCounter = jest.fn().mockResolvedValue(undefined);
  const setEnableRoutingAnimation = jest.fn().mockResolvedValue(undefined);
  const setEnableCompactMode = jest.fn().mockResolvedValue(undefined);
  const setShowQuickCopyActions = jest.fn().mockResolvedValue(undefined);
  const setShowAtRiskPasswordNotifications = jest.fn().mockResolvedValue(undefined);
  const setShowQuickFilters = jest.fn().mockResolvedValue(undefined);

  const mockWidthService: Partial<PopupSizeService> = {
    width$: new BehaviorSubject("default"),
    setWidth: jest.fn().mockResolvedValue(undefined),
  };

  beforeEach(async () => {
    setSelectedTheme.mockClear();
    setShowFavicons.mockClear();
    setEnableBadgeCounter.mockClear();
    setEnableRoutingAnimation.mockClear();
    setShowAtRiskPasswordNotifications.mockClear();
    setShowQuickFilters.mockClear();
    markSeen.mockClear();
    quickFiltersIsNew$.next(true);
    quickFiltersAvailable$.next(true);
    showQuickFilters$.next(false);

    await TestBed.configureTestingModule({
      imports: [AppearanceComponent],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              get fragment() {
                return routeFragment;
              },
            },
          },
        },
        { provide: PlatformUtilsService, useValue: mock<PlatformUtilsService>() },
        { provide: MessagingService, useValue: mock<MessagingService>() },
        { provide: I18nService, useValue: { t: (key: string) => key } },
        { provide: DomainSettingsService, useValue: { showFavicons$, setShowFavicons } },
        { provide: ThemeStateService, useValue: { selectedTheme$, setSelectedTheme } },
        {
          provide: AnimationControlService,
          useValue: { enableRoutingAnimation$, setEnableRoutingAnimation },
        },
        {
          provide: BadgeSettingsServiceAbstraction,
          useValue: { enableBadgeCounter$, setEnableBadgeCounter },
        },
        {
          provide: PopupCompactModeService,
          useValue: { enabled$: enableCompactMode$, setEnabled: setEnableCompactMode },
        },
        {
          provide: VaultCopyButtonsService,
          useValue: {
            showQuickCopyActions$,
            setShowQuickCopyActions,
          } as Partial<VaultCopyButtonsService>,
        },
        {
          provide: VaultQuickFilterSettingsService,
          useValue: {
            available$: quickFiltersAvailable$,
            showQuickFilters$,
            isNew$: quickFiltersIsNew$,
            markSeen,
            setShowQuickFilters,
          } as Partial<VaultQuickFilterSettingsService>,
        },
        {
          provide: PopupSizeService,
          useValue: mockWidthService,
        },
        {
          provide: VaultSettingsService,
          useValue: {
            showAtRiskPasswordNotifications$: of(true),
            setShowAtRiskPasswordNotifications,
          },
        },
        {
          provide: AccountService,
          useValue: {
            activeAccount$: new BehaviorSubject({
              id: "test-user-id",
            } as Account),
          },
        },
        {
          provide: BillingAccountProfileStateService,
          useValue: {
            hasPremiumFromAnySource$: jest.fn().mockReturnValue(hasPremiumFromAnySource$),
          },
        },
      ],
    })
      .overrideComponent(AppearanceComponent, {
        remove: {
          imports: [PopupHeaderComponent, PopupPageComponent],
        },
        add: {
          imports: [MockPopupHeaderComponent, MockPopupPageComponent],
        },
      })
      .compileComponents();

    fixture = TestBed.createComponent(AppearanceComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it("populates the form with the user's current settings", async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(component.appearanceForm.value).toEqual({
      enableAnimations: true,
      enableFavicon: true,
      enableBadgeCounter: true,
      theme: ThemeType.Light,
      enableCompactMode: false,
      showQuickCopyActions: false,
      showQuickFilters: false,
      width: "default",
      showAtRiskNotifications: true,
    });
  });

  describe("jump to quick filters setting", () => {
    let scrollIntoView: jest.Mock;
    const originalMatchMedia = window.matchMedia;
    const originalScrollIntoView = Element.prototype.scrollIntoView;

    beforeEach(() => {
      scrollIntoView = jest.fn();
      Element.prototype.scrollIntoView = scrollIntoView;
    });

    afterEach(() => {
      routeFragment = null;
      window.matchMedia = originalMatchMedia;
      Element.prototype.scrollIntoView = originalScrollIntoView;
    });

    const open = async (fragment: string | null, reduceMotion = false) => {
      routeFragment = fragment;
      window.matchMedia = jest.fn().mockReturnValue({
        matches: reduceMotion,
        addListener: jest.fn(),
        removeListener: jest.fn(),
      });
      const f = TestBed.createComponent(AppearanceComponent);
      f.detectChanges();
      await f.whenStable();
      f.detectChanges();
      await new Promise((resolve) => setTimeout(resolve));
    };

    it("scrolls to the setting when opened with the fragment", async () => {
      await open("show-quick-filters");

      expect(scrollIntoView).toHaveBeenCalledWith({ behavior: "smooth", block: "center" });
    });

    it("does not animate under prefers-reduced-motion", async () => {
      await open("show-quick-filters", true);

      expect(scrollIntoView).toHaveBeenCalledWith({ behavior: "auto", block: "center" });
    });

    it("does not scroll without the fragment", async () => {
      await open(null);

      expect(scrollIntoView).not.toHaveBeenCalled();
    });
  });

  describe("quick filters checkbox", () => {
    const checkbox = () =>
      fixture.nativeElement.querySelector('input[formControlName="showQuickFilters"]');

    it("is shown when the feature is available", () => {
      expect(checkbox()).not.toBeNull();
    });

    it("is hidden without overwriting the stored setting when the feature is unavailable", async () => {
      showQuickFilters$.next(true);
      quickFiltersAvailable$.next(false);
      fixture.detectChanges();

      expect(checkbox()).toBeNull();
      expect(setShowQuickFilters).not.toHaveBeenCalled();
    });

    it("appears and disappears while the page is open", () => {
      quickFiltersAvailable$.next(false);
      fixture.detectChanges();
      expect(checkbox()).toBeNull();

      quickFiltersAvailable$.next(true);
      fixture.detectChanges();
      expect(checkbox()).not.toBeNull();
    });
  });

  describe("quick filters presentation", () => {
    const row = () => fixture.nativeElement.querySelector('[data-testid="quick-filters-row"]');
    const badge = () =>
      fixture.nativeElement.querySelector('[data-testid="quick-filters-new-badge"]');

    it("is the last control in the vault customization card", () => {
      hasPremiumFromAnySource$.next(true);
      fixture.detectChanges();

      const controls = fixture.nativeElement.querySelectorAll(
        "bit-card:last-of-type bit-form-control",
      );
      expect(controls[controls.length - 1]).toBe(row());
      hasPremiumFromAnySource$.next(false);
    });

    it("shows the New badge and highlight while the setting is new", () => {
      expect(badge()).not.toBeNull();
      expect(row().classList.contains("tw-bg-primary-100")).toBe(true);
    });

    it("hides the New badge and highlight once seen", () => {
      quickFiltersIsNew$.next(false);
      fixture.detectChanges();

      expect(badge()).toBeNull();
      expect(row().classList.contains("tw-bg-primary-100")).toBe(false);
    });

    it("marks the setting as seen when the page is left", () => {
      fixture.destroy();

      expect(markSeen).toHaveBeenCalled();
    });

    it("does not mark the setting as seen when the feature is unavailable", () => {
      quickFiltersAvailable$.next(false);
      fixture.detectChanges();

      fixture.destroy();

      expect(markSeen).not.toHaveBeenCalled();
    });
  });

  describe("quick copy actions margin", () => {
    const hasMargin = () =>
      fixture.nativeElement
        .querySelector('input[formControlName="showQuickCopyActions"]')
        .closest("bit-form-control")
        .classList.contains("tw-mb-4");

    afterEach(() => hasPremiumFromAnySource$.next(false));

    it("drops its margin for a non-premium user when it is the last control", () => {
      quickFiltersAvailable$.next(false);
      fixture.detectChanges();

      expect(hasMargin()).toBe(false);
    });

    it("keeps its margin when the quick filters control follows it", () => {
      quickFiltersAvailable$.next(true);
      fixture.detectChanges();

      expect(hasMargin()).toBe(true);
    });

    it("keeps its margin for a premium user", () => {
      hasPremiumFromAnySource$.next(true);
      quickFiltersAvailable$.next(false);
      fixture.detectChanges();

      expect(hasMargin()).toBe(true);
    });
  });

  describe("form changes", () => {
    it("updates the users theme", () => {
      component.appearanceForm.controls.theme.setValue(ThemeType.Light);

      expect(setSelectedTheme).toHaveBeenCalledWith(ThemeType.Light);
    });

    it("updates the users favicon setting", () => {
      component.appearanceForm.controls.enableFavicon.setValue(false);

      expect(setShowFavicons).toHaveBeenCalledWith(false);
    });

    it("updates the users badge counter setting", () => {
      component.appearanceForm.controls.enableBadgeCounter.setValue(false);

      expect(setEnableBadgeCounter).toHaveBeenCalledWith(false);
    });

    it("updates the animation setting", () => {
      component.appearanceForm.controls.enableAnimations.setValue(false);

      expect(setEnableRoutingAnimation).toHaveBeenCalledWith(false);
    });

    it("updates the compact mode setting", () => {
      component.appearanceForm.controls.enableCompactMode.setValue(true);

      expect(setEnableCompactMode).toHaveBeenCalledWith(true);
    });

    it("updates the quick copy actions setting", () => {
      component.appearanceForm.controls.showQuickCopyActions.setValue(true);

      expect(setShowQuickCopyActions).toHaveBeenCalledWith(true);
    });

    it("updates the quick filters setting", () => {
      component.appearanceForm.controls.showQuickFilters.setValue(true);

      expect(setShowQuickFilters).toHaveBeenCalledWith(true);
    });

    it("updates the width setting", () => {
      component.appearanceForm.controls.width.setValue("wide");

      expect(mockWidthService.setWidth).toHaveBeenCalledWith("wide");
    });
  });

  describe("showAtRiskNotifications", () => {
    it("updates the showAtRiskPasswordNotifications setting when changed", async () => {
      await fixture.whenStable();

      component.appearanceForm.controls.showAtRiskNotifications.setValue(false);

      expect(setShowAtRiskPasswordNotifications).toHaveBeenCalledWith(false);
    });

    it("shows the showAtRiskNotifications checkbox only for premium users", async () => {
      hasPremiumFromAnySource$.next(true);
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();

      const checkbox = fixture.debugElement.query(
        By.css('input[formControlName="showAtRiskNotifications"]'),
      );
      expect(checkbox).not.toBeNull();
    });

    it("hides the showAtRiskNotifications checkbox for non-premium users", async () => {
      hasPremiumFromAnySource$.next(false);
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();

      const checkbox = fixture.debugElement.query(
        By.css('input[formControlName="showAtRiskNotifications"]'),
      );
      expect(checkbox).toBeNull();
    });
  });
});
