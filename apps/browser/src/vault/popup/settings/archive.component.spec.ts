import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { provideNoopAnimations } from "@angular/platform-browser/animations";
import { Router } from "@angular/router";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { CollectionService } from "@bitwarden/admin-console/common";
import { PopupRouterCacheService } from "@bitwarden/browser/platform/popup/view-cache/popup-router-cache.service";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { DomainSettingsService } from "@bitwarden/common/autofill/services/domain-settings.service";
import {
  BillingAccountProfileStateService,
  PremiumTrial,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { PremiumUpgradeNudgeService } from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { CipherArchiveService } from "@bitwarden/common/vault/abstractions/cipher-archive.service";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { CipherAuthorizationService } from "@bitwarden/common/vault/services/cipher-authorization.service";
import { CipherViewLike } from "@bitwarden/common/vault/utils/cipher-view-like-utils";
import { DialogService, ToastService } from "@bitwarden/components";
import { LogService } from "@bitwarden/logging";
import { ARCHIVE_NUDGE_OPTIONS, PasswordRepromptService } from "@bitwarden/vault";

import { ArchiveComponent } from "./archive.component";

// 'qrcode-parser' is used by `BrowserTotpCaptureService` but is an es6 module that jest can't compile.
// Mock the entire module here to prevent jest from throwing an error. I wasn't able to find a way to mock the
// `BrowserTotpCaptureService` where jest would not load the file in the first place.
jest.mock("qrcode-parser", () => {});

describe("ArchiveComponent", () => {
  let component: ArchiveComponent;
  let fixture: ComponentFixture<ArchiveComponent>;

  let hasOrganizations: jest.Mock;
  let decryptedCollections$: jest.Mock;
  let navigate: jest.Mock;
  let showPasswordPrompt: jest.Mock;
  let userHasPremium$: jest.Mock;
  let archivedCiphers$: jest.Mock;
  let showSubscriptionEndedMessaging$: BehaviorSubject<boolean>;
  let premiumTrial$: BehaviorSubject<PremiumTrial | null>;
  let userCanArchive$: jest.Mock;
  let featureBasedUpgradePaths$: BehaviorSubject<boolean>;
  let premiumUpgradeNudgeService: MockProxy<PremiumUpgradeNudgeService>;

  beforeEach(async () => {
    navigate = jest.fn();
    showSubscriptionEndedMessaging$ = new BehaviorSubject(false);
    premiumTrial$ = new BehaviorSubject<PremiumTrial | null>(null);
    showPasswordPrompt = jest.fn().mockResolvedValue(true);
    hasOrganizations = jest.fn().mockReturnValue(of(false));
    decryptedCollections$ = jest.fn().mockReturnValue(of([]));
    userHasPremium$ = jest.fn().mockReturnValue(of(false));
    archivedCiphers$ = jest.fn().mockReturnValue(of([{ id: "cipher-1" }]));
    userCanArchive$ = jest.fn().mockReturnValue(of(true));
    featureBasedUpgradePaths$ = new BehaviorSubject<boolean>(false);
    premiumUpgradeNudgeService = mock<PremiumUpgradeNudgeService>();

    await TestBed.configureTestingModule({
      imports: [ArchiveComponent],
      providers: [
        provideNoopAnimations(),
        { provide: Router, useValue: { navigate } },
        {
          provide: AccountService,
          useValue: { activeAccount$: new BehaviorSubject({ id: "user-id" }) },
        },
        {
          provide: BillingAccountProfileStateService,
          useValue: { premiumTrial$: () => premiumTrial$ },
        },
        { provide: PasswordRepromptService, useValue: { showPasswordPrompt } },
        {
          provide: OrganizationService,
          useValue: { hasOrganizations, organizations$: () => of([]) },
        },
        { provide: CollectionService, useValue: { decryptedCollections$ } },
        { provide: CipherService, useValue: mock<CipherService>() },
        {
          provide: CipherArchiveService,
          useValue: {
            userHasPremium$,
            archivedCiphers$,
            userCanArchive$,
            showSubscriptionEndedMessaging$: () => showSubscriptionEndedMessaging$,
          },
        },
        { provide: ToastService, useValue: mock<ToastService>() },
        { provide: PremiumUpgradeNudgeService, useValue: premiumUpgradeNudgeService },
        { provide: PopupRouterCacheService, useValue: mock<PopupRouterCacheService>() },
        { provide: PlatformUtilsService, useValue: mock<PlatformUtilsService>() },
        { provide: LogService, useValue: mock<LogService>() },
        { provide: I18nService, useValue: { t: (key: string) => key } },
        {
          provide: EnvironmentService,
          useValue: {
            environment$: of({
              getIconsUrl: () => "https://icons.example.com",
            }),
          },
        },
        {
          provide: DomainSettingsService,
          useValue: {
            showFavicons$: of(true),
          },
        },
        {
          provide: CipherAuthorizationService,
          useValue: {
            canDeleteCipher$: jest.fn().mockReturnValue(of(true)),
          },
        },
        {
          provide: ConfigService,
          useValue: {
            getFeatureFlag$: jest
              .fn()
              .mockImplementation((flag: FeatureFlag) =>
                flag === FeatureFlag.PM42214_FeatureBasedUpgradePaths
                  ? featureBasedUpgradePaths$.asObservable()
                  : of(false),
              ),
          },
        },
      ],
    })
      .overrideProvider(DialogService, { useValue: mock<DialogService>() })
      .compileComponents();

    fixture = TestBed.createComponent(ArchiveComponent);
    component = fixture.componentInstance;
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe("premium ended notice", () => {
    const notice = (): HTMLElement => fixture.nativeElement.querySelector("bit-card");

    it("says the subscription ended and offers to restart it for a user with no trial", () => {
      showSubscriptionEndedMessaging$.next(true);
      fixture.detectChanges();

      expect(notice().textContent).toContain("premiumSubscriptionEnded");
      expect(notice().textContent).toContain("archivePremiumRestart");
      expect(notice().textContent).toContain("restartPremium");
    });

    it("says the trial ended and offers an upgrade when a reverse Premium trial has ended", () => {
      premiumTrial$.next({
        endDate: new Date(0),
        status: PremiumTrialStatus.Ended,
        daysRemaining: 0,
        lengthDays: 30,
      });
      showSubscriptionEndedMessaging$.next(true);
      fixture.detectChanges();

      expect(notice().textContent).toContain("premiumTrialEndedArchiveTitle");
      expect(notice().textContent).toContain("premiumTrialEndedArchiveDesc");
      expect(notice().textContent).toContain("upgradeToPremium");
      expect(notice().textContent).not.toContain("premiumSubscriptionEnded");
      expect(notice().textContent).not.toContain("restartPremium");
    });

    it("keeps the subscription wording while a reverse Premium trial is running", () => {
      premiumTrial$.next({
        endDate: new Date(Date.now() + 86_400_000),
        status: PremiumTrialStatus.Active,
        daysRemaining: 1,
        lengthDays: 30,
      });
      showSubscriptionEndedMessaging$.next(true);
      fixture.detectChanges();

      expect(notice().textContent).toContain("premiumSubscriptionEnded");
    });
  });

  describe("empty state", () => {
    it("renders vault-empty-vault, scoped to archive, when there are no archived items", () => {
      archivedCiphers$.mockReturnValue(of([]));
      fixture.detectChanges();

      const emptyVault = fixture.debugElement.query(By.css("vault-empty-vault"));
      expect(emptyVault).not.toBeNull();
      expect(emptyVault.componentInstance.scope()?.type).toBe("archive");
      expect(emptyVault.componentInstance.hasItems()).toBe(false);
    });
  });

  describe("upgrade nudge", () => {
    const init = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
    };

    const initAndCaptureOnDismissed = async (): Promise<() => void> => {
      await init();
      return premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mock.calls[0][1]!;
    };

    beforeEach(() => {
      featureBasedUpgradePaths$.next(true);
      userCanArchive$.mockReturnValue(of(false));
      archivedCiphers$.mockReturnValue(of([]));
      premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mockResolvedValue(false);
    });

    it("opens the nudge when the user cannot archive and has no archived items", async () => {
      await init();

      expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).toHaveBeenCalledTimes(1);
      expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).toHaveBeenCalledWith(
        ARCHIVE_NUDGE_OPTIONS,
        expect.any(Function),
      );
    });

    it("does not open the nudge when the flag is off", async () => {
      featureBasedUpgradePaths$.next(false);

      await init();

      expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).not.toHaveBeenCalled();
    });

    it("does not open the nudge when the user can archive", async () => {
      userCanArchive$.mockReturnValue(of(true));

      await init();

      expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).not.toHaveBeenCalled();
    });

    it("does not open the nudge when the user has archived items", async () => {
      archivedCiphers$.mockReturnValue(of([{ id: "cipher-1" }]));

      await init();

      expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).not.toHaveBeenCalled();
    });

    it("returns to the vault list when the nudge is dismissed", async () => {
      const onDismissed = await initAndCaptureOnDismissed();

      onDismissed();

      expect(navigate).toHaveBeenCalledWith(["/tabs/vault"]);
    });

    it("does not navigate when the nudge is dismissed after the page is destroyed", async () => {
      const onDismissed = await initAndCaptureOnDismissed();
      fixture.destroy();

      onDismissed();

      expect(navigate).not.toHaveBeenCalled();
    });

    it("logs and shows an error toast when the nudge fails to open", async () => {
      const error = new Error("nudge failed");
      premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mockRejectedValue(error);

      await init();

      expect(TestBed.inject(LogService).error).toHaveBeenCalledWith(
        "Failed to show the archive upgrade nudge",
        error,
      );
      expect(TestBed.inject(ToastService).showToast).toHaveBeenCalledWith({
        variant: "error",
        message: "unexpectedError",
      });
    });
  });

  describe("canAssignCollections$", () => {
    it("emits true when user has organizations and editable collections", (done) => {
      hasOrganizations.mockReturnValue(of(true));
      decryptedCollections$.mockReturnValue(of([{ id: "col-1", readOnly: false }] as any));

      component["canAssignCollections$"].subscribe((result) => {
        expect(result).toBe(true);
        done();
      });
    });

    it("emits false when user has no organizations", (done) => {
      hasOrganizations.mockReturnValue(of(false));
      decryptedCollections$.mockReturnValue(of([{ id: "col-1", readOnly: false }] as any));

      component["canAssignCollections$"].subscribe((result) => {
        expect(result).toBe(false);
        done();
      });
    });

    it("emits false when all collections are read-only", (done) => {
      hasOrganizations.mockReturnValue(of(true));
      decryptedCollections$.mockReturnValue(of([{ id: "col-1", readOnly: true }] as any));

      component["canAssignCollections$"].subscribe((result) => {
        expect(result).toBe(false);
        done();
      });
    });
  });

  describe("conditionallyNavigateToAssignCollections", () => {
    const mockCipher = {
      id: "cipher-1",
      reprompt: 0,
    } as CipherViewLike;

    it("navigates to assign-collections when reprompt is not required", async () => {
      await component.conditionallyNavigateToAssignCollections(mockCipher);

      expect(navigate).toHaveBeenCalledWith(["/assign-collections"], {
        queryParams: { cipherId: "cipher-1" },
      });
    });

    it("prompts for password when reprompt is required", async () => {
      const cipherWithReprompt = { ...mockCipher, reprompt: 1 };

      await component.conditionallyNavigateToAssignCollections(
        cipherWithReprompt as CipherViewLike,
      );

      expect(showPasswordPrompt).toHaveBeenCalled();
      expect(navigate).toHaveBeenCalledWith(["/assign-collections"], {
        queryParams: { cipherId: "cipher-1" },
      });
    });

    it("does not navigate when password prompt is cancelled", async () => {
      const cipherWithReprompt = { ...mockCipher, reprompt: 1 };
      showPasswordPrompt.mockResolvedValueOnce(false);

      await component.conditionallyNavigateToAssignCollections(
        cipherWithReprompt as CipherViewLike,
      );

      expect(showPasswordPrompt).toHaveBeenCalled();
      expect(navigate).not.toHaveBeenCalled();
    });
  });

  describe("clone menu option", () => {
    const getBitMenuPanel = () => document.querySelector(".bit-menu-panel");

    it("is shown when user has premium", async () => {
      userHasPremium$.mockReturnValue(of(true));

      const testFixture = TestBed.createComponent(ArchiveComponent);
      testFixture.detectChanges();
      await testFixture.whenStable();

      const menuTrigger = testFixture.debugElement.query(By.css('button[aria-haspopup="menu"]'));
      expect(menuTrigger).toBeTruthy();
      (menuTrigger.nativeElement as HTMLButtonElement).click();
      testFixture.detectChanges();

      const menuPanel = getBitMenuPanel();
      expect(menuPanel).toBeTruthy();

      const menuButtons = menuPanel?.querySelectorAll("button[bitMenuItem]");
      const cloneButtonFound = Array.from(menuButtons || []).some(
        (btn) => btn.textContent?.trim() === "clone",
      );

      expect(cloneButtonFound).toBe(true);
    });

    it("is not shown when user does not have premium", async () => {
      userHasPremium$.mockReturnValue(of(false));

      const testFixture = TestBed.createComponent(ArchiveComponent);
      testFixture.detectChanges();
      await testFixture.whenStable();

      const menuTrigger = testFixture.debugElement.query(By.css('button[aria-haspopup="menu"]'));
      expect(menuTrigger).toBeTruthy();
      (menuTrigger.nativeElement as HTMLButtonElement).click();
      testFixture.detectChanges();

      const menuPanel = getBitMenuPanel();
      expect(menuPanel).toBeTruthy();

      const menuButtons = menuPanel?.querySelectorAll("button[bitMenuItem]");
      const cloneButtonFound = Array.from(menuButtons || []).some(
        (btn) => btn.textContent?.trim() === "clone",
      );

      expect(cloneButtonFound).toBe(false);
    });
  });
});
