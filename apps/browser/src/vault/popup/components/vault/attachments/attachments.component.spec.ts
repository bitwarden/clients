import { Component, input, ChangeDetectionStrategy } from "@angular/core";
import { ComponentFixture, TestBed, fakeAsync, tick } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { ActivatedRoute, Router } from "@angular/router";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, NEVER, throwError } from "rxjs";

import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions";
import {
  PremiumTrial,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { PremiumUpgradeNudgeService } from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { FakeAccountService, mockAccountServiceWith } from "@bitwarden/common/spec";
import { CipherId, UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { RevealedCipherService } from "@bitwarden/common/vault/abstractions/revealed-cipher.service";
import { CipherAuthorizationService } from "@bitwarden/common/vault/services/cipher-authorization.service";
import { ButtonComponent, ToastService } from "@bitwarden/components";
import { CipherAttachmentsComponent } from "@bitwarden/vault";

import { PopupFooterComponent } from "../../../../../platform/popup/layout/popup-footer.component";
import { PopupHeaderComponent } from "../../../../../platform/popup/layout/popup-header.component";
import { PopupRouterCacheService } from "../../../../../platform/popup/view-cache/popup-router-cache.service";

import { AttachmentsComponent } from "./attachments.component";

@Component({
  selector: "popup-header",
  template: `<ng-content></ng-content>`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class MockPopupHeaderComponent {
  readonly pageTitle = input<string>();
  readonly backAction = input<() => void>();
}

@Component({
  selector: "popup-footer",
  template: `<ng-content></ng-content>`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class MockPopupFooterComponent {
  readonly pageTitle = input<string>();
}

describe("AttachmentsComponent", () => {
  let component: AttachmentsComponent;
  let fixture: ComponentFixture<AttachmentsComponent>;
  const queryParams = new BehaviorSubject<{ cipherId: string; returnToEdit?: string }>({
    cipherId: "5555-444-3333",
  });
  let cipherAttachment: CipherAttachmentsComponent;
  const navigate = jest.fn();
  const back = jest.fn().mockResolvedValue(undefined);

  const mockUserId = Utils.newGuid() as UserId;
  const premiumTrial$ = new BehaviorSubject<PremiumTrial | null>(null);
  const revealedCipherService = mock<RevealedCipherService>();
  let accountService: FakeAccountService;
  let logService: MockProxy<LogService>;
  let toastService: MockProxy<ToastService>;
  let upgradePathsEnabled$: BehaviorSubject<boolean>;
  let hasPremium$: BehaviorSubject<boolean>;
  let configService: MockProxy<ConfigService>;
  let billingAccountProfileStateService: MockProxy<BillingAccountProfileStateService>;
  let premiumUpgradeNudgeService: MockProxy<PremiumUpgradeNudgeService>;

  beforeEach(async () => {
    back.mockReset().mockResolvedValue(undefined);
    navigate.mockReset().mockResolvedValue(true);
    queryParams.next({ cipherId: "5555-444-3333" });
    premiumTrial$.next(null);
    revealedCipherService.isRevealed.mockReset().mockReturnValue(false);
    revealedCipherService.refresh.mockReset().mockResolvedValue();
    accountService = mockAccountServiceWith(mockUserId);
    logService = mock<LogService>();
    toastService = mock<ToastService>();
    upgradePathsEnabled$ = new BehaviorSubject<boolean>(false);
    hasPremium$ = new BehaviorSubject<boolean>(false);
    configService = mock<ConfigService>();
    configService.getFeatureFlag$.mockReturnValue(upgradePathsEnabled$);
    billingAccountProfileStateService = mock<BillingAccountProfileStateService>();
    billingAccountProfileStateService.hasPremiumFromAnySource$.mockReturnValue(hasPremium$);
    billingAccountProfileStateService.premiumTrial$.mockReturnValue(premiumTrial$);
    premiumUpgradeNudgeService = mock<PremiumUpgradeNudgeService>();
    premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mockResolvedValue(false);

    await TestBed.configureTestingModule({
      imports: [AttachmentsComponent],
      providers: [
        { provide: LogService, useValue: logService },
        { provide: ToastService, useValue: toastService },
        { provide: ConfigService, useValue: configService },
        {
          provide: BillingAccountProfileStateService,
          useValue: billingAccountProfileStateService,
        },
        { provide: PremiumUpgradeNudgeService, useValue: premiumUpgradeNudgeService },
        { provide: PlatformUtilsService, useValue: mock<PlatformUtilsService>() },
        { provide: CipherService, useValue: mock<CipherService>() },
        { provide: PopupRouterCacheService, useValue: { back } },
        { provide: I18nService, useValue: { t: (key: string) => key } },
        { provide: Router, useValue: { navigate } },
        {
          provide: ActivatedRoute,
          useValue: {
            queryParams,
          },
        },
        {
          provide: AccountService,
          useValue: accountService,
        },
        { provide: ApiService, useValue: mock<ApiService>() },
        { provide: OrganizationService, useValue: mock<OrganizationService>() },
        { provide: CipherAuthorizationService, useValue: mock<CipherAuthorizationService>() },
        { provide: RevealedCipherService, useValue: revealedCipherService },
      ],
    })
      .overrideComponent(AttachmentsComponent, {
        remove: {
          imports: [PopupHeaderComponent, PopupFooterComponent],
        },
        add: {
          imports: [MockPopupHeaderComponent, MockPopupFooterComponent],
        },
      })
      .compileComponents();
  });

  const createComponent = () => {
    fixture = TestBed.createComponent(AttachmentsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    cipherAttachment = fixture.debugElement.query(
      By.directive(CipherAttachmentsComponent),
    ).componentInstance;
  };

  const uploadButton = (): HTMLButtonElement =>
    fixture.debugElement.queryAll(By.directive(ButtonComponent))[0].nativeElement;

  const flush = async () => {
    await fixture.whenStable();
    fixture.detectChanges();
  };

  const settle = () => new Promise<void>((resolve) => setTimeout(resolve));

  it("sets `cipherId` from query params", () => {
    createComponent();

    expect(component.cipherId).toBe("5555-444-3333");
  });

  it("passes the submit button to the cipher attachments component", () => {
    createComponent();
    const submitBtn = fixture.debugElement.queryAll(By.directive(ButtonComponent))[0]
      .componentInstance;

    expect(cipherAttachment.submitBtn()).toEqual(submitBtn);
  });

  it("navigates the user to the edit view `onUploadSuccess`", fakeAsync(() => {
    createComponent();
    cipherAttachment.onUploadSuccess.emit();

    tick();

    expect(back).toHaveBeenCalledTimes(1);
  }));

  it("navigates back `onUploadSuccess` in a pop-out opened from the edit screen", fakeAsync(() => {
    queryParams.next({ cipherId: "5555-444-3333", returnToEdit: "true" });
    createComponent();
    cipherAttachment.onUploadSuccess.emit();

    tick();

    expect(back).toHaveBeenCalledTimes(1);
    expect(navigate).not.toHaveBeenCalled();
  }));

  describe("feature-based upgrade paths", () => {
    const errorToast = {
      variant: "error",
      title: null as string | null,
      message: "unexpectedError",
    };

    const setup = async ({ flag, premium }: { flag: boolean; premium: boolean }) => {
      upgradePathsEnabled$.next(flag);
      hasPremium$.next(premium);
      createComponent();
      await flush();
    };

    const onDismissed = (): (() => void) => {
      const [, callback] = premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mock.calls[0];
      if (callback == null) {
        throw new Error("The nudge was opened without an onDismissed callback");
      }
      return callback;
    };

    describe("when the flag is off", () => {
      it("never opens the nudge and keeps Upload visible for a free user", async () => {
        await setup({ flag: false, premium: false });

        expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).not.toHaveBeenCalled();
        expect(uploadButton().classList).not.toContain("tw-hidden");
      });

      it("keeps Upload visible while Premium status has not loaded", async () => {
        billingAccountProfileStateService.hasPremiumFromAnySource$.mockReturnValue(NEVER);

        await setup({ flag: false, premium: false });

        expect(uploadButton().classList).not.toContain("tw-hidden");
      });

      it("keeps Upload visible without an error when the active account goes away", async () => {
        await setup({ flag: false, premium: false });

        accountService.activeAccountSubject.next(null);

        expect(() => fixture.detectChanges()).not.toThrow();
        expect(uploadButton().classList).not.toContain("tw-hidden");
        expect(logService.error).not.toHaveBeenCalled();
        expect(toastService.showToast).not.toHaveBeenCalled();
      });

      it("keeps Upload visible and logs when the Premium read errors", async () => {
        const error = new Error("premium read failed");
        billingAccountProfileStateService.hasPremiumFromAnySource$.mockReturnValue(
          throwError(() => error),
        );

        await setup({ flag: false, premium: false });

        expect(uploadButton().classList).not.toContain("tw-hidden");
        expect(logService.error).toHaveBeenCalledWith(
          "Failed to read Premium status on the attachments page",
          error,
        );
      });
    });

    describe("when the flag is on", () => {
      it("reads the feature-based upgrade paths flag", async () => {
        await setup({ flag: true, premium: false });

        expect(configService.getFeatureFlag$).toHaveBeenCalledWith(
          FeatureFlag.PM42214_FeatureBasedUpgradePaths,
        );
      });

      it("opens the nudge once with the attachments options for a free user", async () => {
        await setup({ flag: true, premium: false });

        expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).toHaveBeenCalledTimes(1);
        const [options] = premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mock.calls[0];
        expect(options).toEqual({
          titleKey: "attachmentsUpgradeTitle",
          descriptionKey: "attachmentsUpgradeDescription",
          checkoutFeatureNameKey: "attachmentsFeatureName",
        });
        expect(options.unlockedFeatureKeys).toBeUndefined();
      });

      it("hides Upload for a free user", async () => {
        await setup({ flag: true, premium: false });

        expect(uploadButton().classList).toContain("tw-hidden");
      });

      it("shows Upload once Premium arrives", async () => {
        await setup({ flag: true, premium: false });
        expect(uploadButton().classList).toContain("tw-hidden");

        hasPremium$.next(true);
        fixture.detectChanges();

        expect(uploadButton().classList).not.toContain("tw-hidden");
      });

      it("keeps Upload visible while Premium status has not loaded", async () => {
        billingAccountProfileStateService.hasPremiumFromAnySource$.mockReturnValue(NEVER);

        await setup({ flag: true, premium: false });

        expect(uploadButton().classList).not.toContain("tw-hidden");
      });

      it("hides Upload and logs when the Premium read errors", async () => {
        const error = new Error("premium read failed");
        billingAccountProfileStateService.hasPremiumFromAnySource$.mockReturnValue(
          throwError(() => error),
        );

        await setup({ flag: true, premium: false });

        expect(uploadButton().classList).toContain("tw-hidden");
        expect(logService.error).toHaveBeenCalledWith(
          "Failed to read Premium status on the attachments page",
          error,
        );
      });

      it("still asks the nudge service and keeps Upload visible for a Premium user", async () => {
        premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mockResolvedValue(true);

        await setup({ flag: true, premium: true });

        expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).toHaveBeenCalledTimes(1);
        expect(uploadButton().classList).not.toContain("tw-hidden");
      });

      it("navigates back when the nudge is dismissed", async () => {
        await setup({ flag: true, premium: false });

        onDismissed()();
        await settle();

        expect(back).toHaveBeenCalledTimes(1);
        expect(back).toHaveBeenCalledWith(true);
        expect(navigate).not.toHaveBeenCalled();
      });

      describe("in a pop-out opened from the edit screen", () => {
        const editScreen = [
          ["/edit-cipher"],
          { queryParams: { cipherId: "5555-444-3333" }, replaceUrl: true },
        ];

        beforeEach(() => {
          queryParams.next({ cipherId: "5555-444-3333", returnToEdit: "true" });
        });

        it("replaces Attachments with the edit screen when the nudge is dismissed", async () => {
          await setup({ flag: true, premium: false });

          onDismissed()();
          await settle();

          expect(navigate).toHaveBeenCalledTimes(1);
          expect(navigate).toHaveBeenCalledWith(...editScreen);
          expect(back).not.toHaveBeenCalled();
        });

        it("navigates back when the edit screen does not open", async () => {
          navigate.mockResolvedValue(false);
          await setup({ flag: true, premium: false });

          onDismissed()();
          await settle();

          expect(navigate).toHaveBeenCalledWith(...editScreen);
          expect(back).toHaveBeenCalledTimes(1);
          expect(back).toHaveBeenCalledWith(true);
        });

        it("logs when opening the edit screen fails", async () => {
          const error = new Error("navigation failed");
          navigate.mockRejectedValue(error);
          await setup({ flag: true, premium: false });

          onDismissed()();
          await settle();

          expect(logService.error).toHaveBeenCalledWith(
            "Failed to navigate back from the attachments upgrade nudge",
            error,
          );
          expect(toastService.showToast).not.toHaveBeenCalled();
        });

        it("does not navigate when the nudge is dismissed after the page is destroyed", async () => {
          await setup({ flag: true, premium: false });
          const callback = onDismissed();

          fixture.destroy();
          callback();
          await settle();

          expect(navigate).not.toHaveBeenCalled();
          expect(back).not.toHaveBeenCalled();
        });
      });

      it("does not navigate when the nudge is dismissed after the page is destroyed", async () => {
        await setup({ flag: true, premium: false });
        const callback = onDismissed();

        fixture.destroy();
        callback();
        await settle();

        expect(back).not.toHaveBeenCalled();
      });

      it("logs when navigating back from the nudge fails", async () => {
        const error = new Error("navigation failed");
        back.mockRejectedValue(error);
        await setup({ flag: true, premium: false });

        onDismissed()();
        await settle();

        expect(logService.error).toHaveBeenCalledWith(
          "Failed to navigate back from the attachments upgrade nudge",
          error,
        );
        expect(toastService.showToast).not.toHaveBeenCalled();
      });

      it("logs and shows an error toast when the nudge cannot be shown", async () => {
        const error = new Error("nudge failed");
        premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mockRejectedValue(error);

        await setup({ flag: true, premium: false });

        expect(logService.error).toHaveBeenCalledWith(
          "Failed to show the attachments upgrade nudge",
          error,
        );
        expect(toastService.showToast).toHaveBeenCalledWith(errorToast);
        expect(back).not.toHaveBeenCalled();
      });

      it("hides Upload without an error when the active account goes away", async () => {
        premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mockResolvedValue(true);
        await setup({ flag: true, premium: true });
        expect(uploadButton().classList).not.toContain("tw-hidden");

        accountService.activeAccountSubject.next(null);

        expect(() => fixture.detectChanges()).not.toThrow();
        expect(uploadButton().classList).toContain("tw-hidden");
        expect(logService.error).not.toHaveBeenCalled();
      });
    });
  });

  describe("reverse Premium trial", () => {
    const trial = (status: PremiumTrialStatus): PremiumTrial => ({
      endDate: new Date("2027-01-31T08:30:00.000Z"),
      status,
      daysRemaining: status === PremiumTrialStatus.Active ? 25 : 0,
      lengthDays: 30,
    });

    const tile = (): HTMLElement | null =>
      fixture.nativeElement.querySelector('[data-testid="premium-trial-feature-tile"]');
    const tileHost = (): HTMLElement | null =>
      fixture.nativeElement.querySelector("app-premium-trial-feature-tile");
    const includedText = (): HTMLElement | null =>
      fixture.nativeElement.querySelector('[data-testid="attachments-included-in-trial"]');

    it("assigns the tile to title-start and the trial text to title-end", () => {
      premiumTrial$.next(trial(PremiumTrialStatus.Active));
      hasPremium$.next(true);
      createComponent();

      expect(tile()).not.toBeNull();
      expect(tileHost()!.getAttribute("slot")).toBe("title-start");
      expect(includedText()!.getAttribute("slot")).toBe("title-end");
      expect(includedText()!.textContent!.trim()).toBe("premiumTrialIncluded");
    });

    it("hides the tile from screen readers, as the text already says it", () => {
      premiumTrial$.next(trial(PremiumTrialStatus.Active));
      hasPremium$.next(true);
      createComponent();

      expect(tile()!.getAttribute("aria-hidden")).toBe("true");
      expect(tile()!.hasAttribute("aria-label")).toBe(false);
    });

    it.each([
      ["the user has no trial", null],
      ["the trial has ended", trial(PremiumTrialStatus.Ended)],
    ])("shows no trial text in the header when %s", (_label, current) => {
      premiumTrial$.next(current);
      createComponent();

      expect(tileHost()).not.toBeNull();
      expect(includedText()).toBeNull();
    });
  });

  describe("when the cipher is revealed", () => {
    const cipherId = "5555-444-3333" as CipherId;

    beforeEach(() => {
      revealedCipherService.isRevealed.mockReturnValue(true);
    });

    it("refreshes the revealed copy before navigating back after an upload", fakeAsync(() => {
      createComponent();
      revealedCipherService.refresh.mockImplementation(async () => {
        expect(back).not.toHaveBeenCalled();
      });

      cipherAttachment.onUploadSuccess.emit();
      tick();

      expect(revealedCipherService.isRevealed).toHaveBeenCalledWith(mockUserId, cipherId);
      expect(revealedCipherService.refresh).toHaveBeenCalledWith(mockUserId, cipherId);
      expect(back).toHaveBeenCalledTimes(1);
    }));

    it("refreshes the revealed copy after a removal", fakeAsync(() => {
      createComponent();
      cipherAttachment.onRemoveSuccess.emit();
      tick();

      expect(revealedCipherService.refresh).toHaveBeenCalledWith(mockUserId, cipherId);
      expect(back).not.toHaveBeenCalled();
    }));
  });

  it("does not refresh a cipher that is not revealed", fakeAsync(() => {
    createComponent();
    cipherAttachment.onUploadSuccess.emit();
    cipherAttachment.onRemoveSuccess.emit();
    tick();

    expect(revealedCipherService.refresh).not.toHaveBeenCalled();
  }));
});
