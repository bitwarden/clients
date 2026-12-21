import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { Router } from "@angular/router";
import { RouterTestingModule } from "@angular/router/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { BrowserApi } from "@bitwarden/browser/platform/browser/browser-api";
import BrowserPopupUtils from "@bitwarden/browser/platform/browser/browser-popup-utils";
import { PopupRouterCacheService } from "@bitwarden/browser/platform/popup/view-cache/popup-router-cache.service";
import { RouteHistoryCacheState } from "@bitwarden/browser/platform/services/popup-view-cache-background.service";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions";
import {
  PremiumTrial,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { ProductTierType } from "@bitwarden/common/billing/enums";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { mockAccountInfoWith } from "@bitwarden/common/spec";
import { CipherId, OrganizationId, UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import { CipherType } from "@bitwarden/common/vault/enums";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { ToastService } from "@bitwarden/components";
import { CipherFormContainer } from "@bitwarden/vault";

import { OpenAttachmentsComponent } from "./open-attachments.component";

describe("OpenAttachmentsComponent", () => {
  let component: OpenAttachmentsComponent;
  let fixture: ComponentFixture<OpenAttachmentsComponent>;
  let router: Router;
  const showToast = jest.fn();
  const hasPremiumFromAnySource$ = new BehaviorSubject<boolean>(true);
  const premiumTrial$ = new BehaviorSubject<PremiumTrial | null>(null);
  const cipherView = {
    id: "5555-444-3333",
    type: CipherType.Login,
    name: "Test Login",
    login: {
      username: "username",
      password: "password",
    },
  } as CipherView;

  const org = {
    name: "Test Org",
    productTierType: ProductTierType.Enterprise,
  } as Organization;

  const mockCipherService = {
    cipherView$: jest.fn().mockReturnValue(of(cipherView)),
  };
  const organizations$ = jest.fn().mockReturnValue(of([org]));

  const mockUserId = Utils.newGuid() as UserId;
  const accountService = {
    activeAccount$: of({
      id: mockUserId,
      ...mockAccountInfoWith({
        email: "test@email.com",
        name: "Test User",
      }),
    }),
  };
  const formStatusChange$ = new BehaviorSubject<"enabled" | "disabled">("enabled");
  const getFeatureFlag = jest.fn().mockResolvedValue(false);
  let logService: MockProxy<LogService>;
  const savedHistory: RouteHistoryCacheState[] = [
    { url: "/tabs/vault", options: { resetRouterCacheOnTabChange: false } },
    { url: "/view-cipher?cipherId=5555-444-3333", options: { resetRouterCacheOnTabChange: false } },
    { url: "/edit-cipher?cipherId=5555-444-3333", options: { resetRouterCacheOnTabChange: true } },
  ];
  let popupRouterCacheService: MockProxy<PopupRouterCacheService>;

  beforeEach(async () => {
    logService = mock<LogService>();
    mockCipherService.cipherView$.mockClear();
    getFeatureFlag.mockReset().mockResolvedValue(false);
    showToast.mockClear();
    organizations$.mockClear();
    hasPremiumFromAnySource$.next(true);
    premiumTrial$.next(null);
    formStatusChange$.next("enabled");
    popupRouterCacheService = mock<PopupRouterCacheService>();
    popupRouterCacheService.keepHistoryOnTabChange.mockResolvedValue(savedHistory);
    popupRouterCacheService.setHistory.mockResolvedValue([]);

    await TestBed.configureTestingModule({
      imports: [OpenAttachmentsComponent, RouterTestingModule],
      providers: [
        { provide: I18nService, useValue: { t: (key: string) => key } },
        { provide: LogService, useValue: logService },
        {
          provide: ConfigService,
          useValue: { getFeatureFlag$: () => of(false), getFeatureFlag },
        },
        {
          provide: BillingAccountProfileStateService,
          useValue: {
            hasPremiumFromAnySource$: () => hasPremiumFromAnySource$,
            premiumTrial$: () => premiumTrial$,
          },
        },
        {
          provide: CipherService,
          useValue: mockCipherService,
        },
        {
          provide: CipherFormContainer,
          useValue: { formStatusChange$ },
        },
        {
          provide: ToastService,
          useValue: { showToast },
        },
        {
          provide: OrganizationService,
          useValue: { organizations$ },
        },
        {
          provide: AccountService,
          useValue: accountService,
        },
        {
          provide: PremiumUpgradePromptService,
          useValue: {
            promptForPremium: jest.fn().mockResolvedValue(null),
          },
        },
        {
          provide: PopupRouterCacheService,
          useValue: popupRouterCacheService,
        },
      ],
    }).compileComponents();
  });

  beforeEach(async () => {
    fixture = TestBed.createComponent(OpenAttachmentsComponent);
    component = fixture.componentInstance;
    component.cipherId = "5555-444-3333" as CipherId;
    router = TestBed.inject(Router);
    jest.spyOn(router, "navigate").mockResolvedValue(true);
    fixture.detectChanges();
  });

  it("navigates to attachments route", async () => {
    component.canAccessAttachments = true;
    await component.ngOnInit();

    await component.openAttachments();

    expect(router.navigate).toHaveBeenCalledWith(["/attachments"], {
      queryParams: { cipherId: "5555-444-3333" },
    });
  });

  it("routes the user to the premium page when they cannot access premium features", async () => {
    const premiumUpgradeService = TestBed.inject(PremiumUpgradePromptService);
    hasPremiumFromAnySource$.next(false);

    await component.openAttachments();

    expect(premiumUpgradeService.promptForPremium).toHaveBeenCalled();
  });

  describe("feature-based upgrade paths", () => {
    let promptForPremium: jest.Mock;
    let inPopup: jest.SpyInstance;
    let openPopout: jest.SpyInstance;
    let closePopup: jest.SpyInstance;

    const attachmentsPopoutUrl =
      "popup/index.html#/attachments?cipherId=5555-444-3333&returnToEdit=true";
    const popoutWindow = { id: 7 } as chrome.windows.Window;
    const errorToast = {
      variant: "error",
      title: null as string | null,
      message: "unexpectedError",
    };

    beforeEach(() => {
      promptForPremium = TestBed.inject(PremiumUpgradePromptService).promptForPremium as jest.Mock;
      promptForPremium.mockClear();
      inPopup = jest.spyOn(BrowserPopupUtils, "inPopup").mockReturnValue(true);
      openPopout = jest.spyOn(BrowserPopupUtils, "openPopout").mockResolvedValue(popoutWindow);
      closePopup = jest.spyOn(BrowserApi, "closePopup").mockImplementation(() => {});
      component.cipherIsAPartOfFreeOrg = false;
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    describe("flag off", () => {
      beforeEach(() => {
        getFeatureFlag.mockResolvedValue(false);
      });

      it("prompts a free user without navigating or opening a pop-out", async () => {
        component.canAccessAttachments = false;

        await component.openAttachments();

        expect(promptForPremium).toHaveBeenCalledTimes(1);
        expect(router.navigate).not.toHaveBeenCalled();
        expect(openPopout).not.toHaveBeenCalled();
      });

      it("navigates a Premium user", async () => {
        component.canAccessAttachments = true;

        await component.openAttachments();

        expect(router.navigate).toHaveBeenCalledWith(["/attachments"], {
          queryParams: { cipherId: "5555-444-3333" },
        });
        expect(openPopout).not.toHaveBeenCalled();
      });

      it("prompts a free user editing a free-org cipher without a toast", async () => {
        component.canAccessAttachments = false;
        component.cipherIsAPartOfFreeOrg = true;

        await component.openAttachments();

        expect(promptForPremium).toHaveBeenCalledTimes(1);
        expect(showToast).not.toHaveBeenCalled();
      });
    });

    describe("flag on", () => {
      beforeEach(() => {
        getFeatureFlag.mockResolvedValue(true);
      });

      it("reads the feature-based upgrade paths flag", async () => {
        await component.openAttachments();

        expect(getFeatureFlag).toHaveBeenCalledWith(FeatureFlag.PM42214_FeatureBasedUpgradePaths);
      });

      it("pops a free user out of the docked popup to the attachments page", async () => {
        component.canAccessAttachments = false;

        await component.openAttachments();

        expect(openPopout).toHaveBeenCalledWith(attachmentsPopoutUrl);
        expect(closePopup).toHaveBeenCalledWith(window);
        expect(router.navigate).not.toHaveBeenCalled();
        expect(promptForPremium).not.toHaveBeenCalled();
        expect(showToast).not.toHaveBeenCalled();
      });

      it("keeps the docked popup open until the pop-out window exists", async () => {
        component.canAccessAttachments = false;
        let resolvePopout!: (popout: chrome.windows.Window) => void;
        openPopout.mockReturnValue(
          new Promise<chrome.windows.Window>((resolve) => {
            resolvePopout = resolve;
          }),
        );

        const opening = component.openAttachments();
        await new Promise((resolve) => setTimeout(resolve));

        expect(openPopout).toHaveBeenCalledWith(attachmentsPopoutUrl);
        expect(closePopup).not.toHaveBeenCalled();

        resolvePopout(popoutWindow);
        await opening;

        expect(closePopup).toHaveBeenCalledTimes(1);
      });

      it("keeps the docked popup open, logs and shows an error toast when no pop-out window is created", async () => {
        component.canAccessAttachments = false;
        openPopout.mockResolvedValue(undefined);

        await component.openAttachments();

        expect(closePopup).not.toHaveBeenCalled();
        expect(logService.error).toHaveBeenCalledWith(
          "Failed to open the attachments pop-out",
          expect.any(Error),
        );
        expect(showToast).toHaveBeenCalledWith(errorToast);
        expect(router.navigate).not.toHaveBeenCalled();
      });

      it("keeps the docked popup open, logs and shows an error toast when opening the pop-out fails", async () => {
        component.canAccessAttachments = false;
        const error = new Error("windows.create failed");
        openPopout.mockRejectedValue(error);

        await expect(component.openAttachments()).resolves.toBeUndefined();

        expect(closePopup).not.toHaveBeenCalled();
        expect(logService.error).toHaveBeenCalledWith(
          "Failed to open the attachments pop-out",
          error,
        );
        expect(showToast).toHaveBeenCalledWith(errorToast);
        expect(router.navigate).not.toHaveBeenCalled();
      });

      describe("saved popup history", () => {
        beforeEach(() => {
          component.canAccessAttachments = false;
        });

        it("stops a tab change from resetting the edit screen", async () => {
          await component.openAttachments();

          expect(popupRouterCacheService.keepHistoryOnTabChange).toHaveBeenCalledTimes(1);
          expect(popupRouterCacheService.setHistory).not.toHaveBeenCalled();
        });

        it("is saved before the pop-out opens", async () => {
          let finishSaving!: () => void;
          popupRouterCacheService.keepHistoryOnTabChange.mockReturnValue(
            new Promise<RouteHistoryCacheState[]>((resolve) => {
              finishSaving = () => resolve(savedHistory);
            }),
          );

          const opening = component.openAttachments();
          await new Promise((resolve) => setTimeout(resolve));

          expect(popupRouterCacheService.keepHistoryOnTabChange).toHaveBeenCalledTimes(1);
          expect(openPopout).not.toHaveBeenCalled();

          finishSaving();
          await opening;

          expect(openPopout).toHaveBeenCalledWith(attachmentsPopoutUrl);
        });

        it.each([
          ["no pop-out window is created", () => openPopout.mockResolvedValue(undefined)],
          ["opening the pop-out fails", () => openPopout.mockRejectedValue(new Error("failed"))],
        ])("is put back when %s", async (_, arrange) => {
          arrange();

          await component.openAttachments();

          expect(popupRouterCacheService.setHistory).toHaveBeenCalledTimes(1);
          expect(popupRouterCacheService.setHistory).toHaveBeenCalledWith(savedHistory);
          expect(showToast).toHaveBeenCalledWith(errorToast);
        });

        it("is not put back when it was left unchanged", async () => {
          popupRouterCacheService.keepHistoryOnTabChange.mockResolvedValue(null);
          openPopout.mockResolvedValue(undefined);

          await component.openAttachments();

          expect(popupRouterCacheService.setHistory).not.toHaveBeenCalled();
          expect(showToast).toHaveBeenCalledWith(errorToast);
        });

        it("logs and still shows the error toast when it cannot be put back", async () => {
          const error = new Error("storage failed");
          openPopout.mockResolvedValue(undefined);
          popupRouterCacheService.setHistory.mockRejectedValue(error);

          await expect(component.openAttachments()).resolves.toBeUndefined();

          expect(logService.error).toHaveBeenCalledWith(
            "Failed to restore the popup route history",
            error,
          );
          expect(showToast).toHaveBeenCalledWith(errorToast);
          expect(closePopup).not.toHaveBeenCalled();
        });

        it("logs and still opens the pop-out when it cannot be saved", async () => {
          const error = new Error("storage failed");
          popupRouterCacheService.keepHistoryOnTabChange.mockRejectedValue(error);

          await expect(component.openAttachments()).resolves.toBeUndefined();

          expect(logService.error).toHaveBeenCalledWith(
            "Failed to keep the edit screen in the popup route history",
            error,
          );
          expect(openPopout).toHaveBeenCalledWith(attachmentsPopoutUrl);
          expect(closePopup).toHaveBeenCalledWith(window);
          expect(showToast).not.toHaveBeenCalled();
        });

        it("is left alone for a Premium user", async () => {
          component.canAccessAttachments = true;

          await component.openAttachments();

          expect(popupRouterCacheService.keepHistoryOnTabChange).not.toHaveBeenCalled();
        });

        it("is left alone outside the docked popup", async () => {
          inPopup.mockReturnValue(false);

          await component.openAttachments();

          expect(popupRouterCacheService.keepHistoryOnTabChange).not.toHaveBeenCalled();
        });

        it("is left alone for a free-org cipher", async () => {
          component.cipherIsAPartOfFreeOrg = true;

          await component.openAttachments();

          expect(popupRouterCacheService.keepHistoryOnTabChange).not.toHaveBeenCalled();
        });

        it("is left alone with the flag off", async () => {
          getFeatureFlag.mockResolvedValue(false);

          await component.openAttachments();

          expect(popupRouterCacheService.keepHistoryOnTabChange).not.toHaveBeenCalled();
        });
      });

      it("navigates a free user outside the docked popup", async () => {
        component.canAccessAttachments = false;
        inPopup.mockReturnValue(false);

        await component.openAttachments();

        expect(router.navigate).toHaveBeenCalledWith(["/attachments"], {
          queryParams: { cipherId: "5555-444-3333" },
        });
        expect(openPopout).not.toHaveBeenCalled();
        expect(promptForPremium).not.toHaveBeenCalled();
      });

      it("navigates a Premium user without opening a pop-out", async () => {
        component.canAccessAttachments = true;

        await component.openAttachments();

        expect(router.navigate).toHaveBeenCalledWith(["/attachments"], {
          queryParams: { cipherId: "5555-444-3333" },
        });
        expect(openPopout).not.toHaveBeenCalled();
      });

      it("shows the free-org toast to a free user without a pop-out or navigation", async () => {
        component.canAccessAttachments = false;
        component.cipherIsAPartOfFreeOrg = true;

        await component.openAttachments();

        expect(showToast).toHaveBeenCalledWith({
          variant: "error",
          title: null,
          message: "freeOrgsCannotUseAttachments",
        });
        expect(openPopout).not.toHaveBeenCalled();
        expect(router.navigate).not.toHaveBeenCalled();
        expect(promptForPremium).not.toHaveBeenCalled();
      });

      it("shows the free-org toast to a Premium user without a pop-out or navigation", async () => {
        component.canAccessAttachments = true;
        component.cipherIsAPartOfFreeOrg = true;

        await component.openAttachments();

        expect(showToast).toHaveBeenCalledWith({
          variant: "error",
          title: null,
          message: "freeOrgsCannotUseAttachments",
        });
        expect(openPopout).not.toHaveBeenCalled();
        expect(router.navigate).not.toHaveBeenCalled();
      });
    });
  });

  it("disables attachments when the edit form is disabled", () => {
    formStatusChange$.next("disabled");
    fixture.detectChanges();

    let button = fixture.debugElement.query(By.css("button"));

    expect(button.nativeElement.disabled).toBe(true);

    formStatusChange$.next("enabled");
    fixture.detectChanges();

    button = fixture.debugElement.query(By.css("button"));
    expect(button.nativeElement.disabled).toBe(false);
  });

  describe("reverse Premium trial", () => {
    const trial = (status: PremiumTrialStatus): PremiumTrial => ({
      endDate: new Date("2027-01-31T08:30:00.000Z"),
      status,
      daysRemaining: status === PremiumTrialStatus.Active ? 25 : 0,
      lengthDays: 30,
    });

    const tile = () =>
      fixture.debugElement.query(By.css('[data-testid="premium-trial-feature-tile"]'));

    it("marks Attachments as included during an active trial", () => {
      premiumTrial$.next(trial(PremiumTrialStatus.Active));
      fixture.detectChanges();

      expect(tile()).not.toBeNull();
      expect(tile().nativeElement.getAttribute("aria-label")).toBe("premiumTrialIncluded");
    });

    it.each([
      ["the user has no trial", null],
      ["the trial has ended", trial(PremiumTrialStatus.Ended)],
    ])("shows no trial tile when %s", (_label, current) => {
      premiumTrial$.next(current);
      fixture.detectChanges();

      expect(tile()).toBeNull();
    });
  });

  describe("Free Orgs", () => {
    beforeEach(() => {
      component.cipherIsAPartOfFreeOrg = false;
    });

    it("sets `cipherIsAPartOfFreeOrg` to false when the cipher is not a part of an organization", async () => {
      cipherView.organizationId = "";

      await component.ngOnInit();

      expect(component.cipherIsAPartOfFreeOrg).toBe(false);
    });

    it("sets `cipherIsAPartOfFreeOrg` to true when the cipher is a part of a free organization", async () => {
      cipherView.organizationId = "888-333-333";
      org.productTierType = ProductTierType.Free;
      org.id = cipherView.organizationId as OrganizationId;

      await component.ngOnInit();

      expect(component.cipherIsAPartOfFreeOrg).toBe(true);
    });

    it("sets `cipherIsAPartOfFreeOrg` to false when the organization is not free", async () => {
      cipherView.organizationId = "888-333-333";
      org.productTierType = ProductTierType.Families;
      org.id = cipherView.organizationId as OrganizationId;

      await component.ngOnInit();

      expect(component.cipherIsAPartOfFreeOrg).toBe(false);
    });

    it("shows toast when the cipher is a part of a free org", async () => {
      component.canAccessAttachments = true;
      component.cipherIsAPartOfFreeOrg = true;

      await component.openAttachments();

      expect(showToast).toHaveBeenCalledWith({
        variant: "error",
        title: null,
        message: "freeOrgsCannotUseAttachments",
      });
    });
  });
});
