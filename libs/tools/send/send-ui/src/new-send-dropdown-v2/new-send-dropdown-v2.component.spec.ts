import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions";
import { PremiumUpgradeNudgeService } from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { SendType } from "@bitwarden/common/tools/send/types/send-type";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";

import { FILE_SEND_NUDGE_OPTIONS } from "../premium-upgrade-nudge-options";
import { SendPolicyService } from "../services/send-policy.service";

import { NewSendDropdownV2Component } from "./new-send-dropdown-v2.component";

describe("NewSendDropdownV2Component", () => {
  let component: NewSendDropdownV2Component;
  let fixture: ComponentFixture<NewSendDropdownV2Component>;
  let billingService: MockProxy<BillingAccountProfileStateService>;
  let accountService: MockProxy<AccountService>;
  let premiumUpgradeService: MockProxy<PremiumUpgradePromptService>;
  let premiumUpgradeNudgeService: MockProxy<PremiumUpgradeNudgeService>;
  let upgradePathsFlag: boolean;

  beforeEach(async () => {
    billingService = mock<BillingAccountProfileStateService>();
    accountService = mock<AccountService>();
    premiumUpgradeService = mock<PremiumUpgradePromptService>();
    premiumUpgradeNudgeService = mock<PremiumUpgradeNudgeService>();
    upgradePathsFlag = false;

    // Default: user has premium
    accountService.activeAccount$ = of({ id: "user-123" } as any);
    billingService.hasPremiumFromAnySource$.mockReturnValue(of(true));

    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);

    await TestBed.configureTestingModule({
      imports: [NewSendDropdownV2Component],
      providers: [
        { provide: BillingAccountProfileStateService, useValue: billingService },
        { provide: AccountService, useValue: accountService },
        { provide: PremiumUpgradePromptService, useValue: premiumUpgradeService },
        { provide: PremiumUpgradeNudgeService, useValue: premiumUpgradeNudgeService },
        { provide: I18nService, useValue: i18nService },
        {
          provide: ConfigService,
          useValue: {
            getFeatureFlag$: jest.fn((flag: FeatureFlag) =>
              of(flag === FeatureFlag.PM42214_FeatureBasedUpgradePaths ? upgradePathsFlag : false),
            ),
            getFeatureFlag: jest.fn(async (flag: FeatureFlag) =>
              flag === FeatureFlag.PM42214_FeatureBasedUpgradePaths ? upgradePathsFlag : false,
            ),
          },
        },
        {
          provide: SendPolicyService,
          useValue: {
            allowedSendTypes$: of([]),
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(NewSendDropdownV2Component);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it("should create", () => {
    expect(component).toBeTruthy();
  });

  describe("input signals", () => {
    it("has correct default input values", () => {
      expect(component.hideIcon()).toBe(false);
      expect(component.buttonType()).toBe("primary");
    });

    it("accepts input signal values", () => {
      fixture.componentRef.setInput("hideIcon", true);
      fixture.componentRef.setInput("buttonType", "secondary");

      expect(component.hideIcon()).toBe(true);
      expect(component.buttonType()).toBe("secondary");
    });
  });

  describe("premium status detection", () => {
    it("hasNoPremium is false when user has premium", () => {
      billingService.hasPremiumFromAnySource$.mockReturnValue(of(true));
      accountService.activeAccount$ = of({ id: "user-123" } as any);

      fixture = TestBed.createComponent(NewSendDropdownV2Component);
      component = fixture.componentInstance;
      fixture.detectChanges();

      expect(component["hasNoPremium"]()).toBe(false);
    });

    it("hasNoPremium is true when user lacks premium", () => {
      billingService.hasPremiumFromAnySource$.mockReturnValue(of(false));
      accountService.activeAccount$ = of({ id: "user-123" } as any);

      fixture = TestBed.createComponent(NewSendDropdownV2Component);
      component = fixture.componentInstance;
      fixture.detectChanges();

      expect(component["hasNoPremium"]()).toBe(true);
    });

    it("hasNoPremium defaults to true when no active account", () => {
      accountService.activeAccount$ = of(null);

      fixture = TestBed.createComponent(NewSendDropdownV2Component);
      component = fixture.componentInstance;
      fixture.detectChanges();

      expect(component["hasNoPremium"]()).toBe(true);
    });

    it("hasNoPremium updates reactively when premium status changes", async () => {
      const premiumSubject = new BehaviorSubject(false);
      billingService.hasPremiumFromAnySource$.mockReturnValue(premiumSubject.asObservable());

      fixture = TestBed.createComponent(NewSendDropdownV2Component);
      component = fixture.componentInstance;
      fixture.detectChanges();

      expect(component["hasNoPremium"]()).toBe(true);

      premiumSubject.next(true);
      await fixture.whenStable();
      fixture.detectChanges();

      expect(component["hasNoPremium"]()).toBe(false);
    });
  });

  describe("text send functionality", () => {
    it("onTextSendClick emits SendType.Text", () => {
      const emitSpy = jest.fn();
      component.addSend.subscribe(emitSpy);

      component["onTextSendClick"]();

      expect(emitSpy).toHaveBeenCalledWith(SendType.Text);
    });

    it("allows text send without premium", () => {
      billingService.hasPremiumFromAnySource$.mockReturnValue(of(false));

      fixture = TestBed.createComponent(NewSendDropdownV2Component);
      component = fixture.componentInstance;
      fixture.detectChanges();

      const emitSpy = jest.fn();
      component.addSend.subscribe(emitSpy);

      component["onTextSendClick"]();

      expect(emitSpy).toHaveBeenCalledWith(SendType.Text);
      expect(premiumUpgradeService.promptForPremium).not.toHaveBeenCalled();
    });
  });

  describe("file send premium gating", () => {
    it("onFileSendClick emits SendType.File when user has premium", async () => {
      const emitSpy = jest.fn();
      component.addSend.subscribe(emitSpy);

      await component["onFileSendClick"]();

      expect(emitSpy).toHaveBeenCalledWith(SendType.File);
      expect(premiumUpgradeService.promptForPremium).not.toHaveBeenCalled();
    });

    it("onFileSendClick shows premium prompt without premium", async () => {
      billingService.hasPremiumFromAnySource$.mockReturnValue(of(false));
      premiumUpgradeService.promptForPremium.mockResolvedValue();

      fixture = TestBed.createComponent(NewSendDropdownV2Component);
      component = fixture.componentInstance;
      fixture.detectChanges();

      const emitSpy = jest.fn();
      component.addSend.subscribe(emitSpy);

      await component["onFileSendClick"]();

      expect(premiumUpgradeService.promptForPremium).toHaveBeenCalled();
      expect(emitSpy).not.toHaveBeenCalled();
    });

    it("does not emit file send type when premium prompt is shown", async () => {
      billingService.hasPremiumFromAnySource$.mockReturnValue(of(false));

      fixture = TestBed.createComponent(NewSendDropdownV2Component);
      component = fixture.componentInstance;
      fixture.detectChanges();

      const emitSpy = jest.fn();
      component.addSend.subscribe(emitSpy);

      await component["onFileSendClick"]();

      expect(emitSpy).not.toHaveBeenCalledWith(SendType.File);
    });

    it("allows file send after user gains premium", async () => {
      const premiumSubject = new BehaviorSubject(false);
      billingService.hasPremiumFromAnySource$.mockReturnValue(premiumSubject.asObservable());

      fixture = TestBed.createComponent(NewSendDropdownV2Component);
      component = fixture.componentInstance;
      fixture.detectChanges();

      // Initially no premium
      let emitSpy = jest.fn();
      component.addSend.subscribe(emitSpy);
      await component["onFileSendClick"]();
      expect(premiumUpgradeService.promptForPremium).toHaveBeenCalled();

      // Gain premium
      premiumSubject.next(true);
      await fixture.whenStable();
      fixture.detectChanges();

      // Now should emit
      emitSpy = jest.fn();
      component.addSend.subscribe(emitSpy);
      await component["onFileSendClick"]();
      expect(emitSpy).toHaveBeenCalledWith(SendType.File);
    });
  });

  describe("file send upgrade nudge", () => {
    function createFreeUserComponent() {
      billingService.hasPremiumFromAnySource$.mockReturnValue(of(false));
      fixture = TestBed.createComponent(NewSendDropdownV2Component);
      component = fixture.componentInstance;
      fixture.detectChanges();
    }

    it("emits File when the nudge reports the user can proceed", async () => {
      upgradePathsFlag = true;
      premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mockResolvedValue(true);
      createFreeUserComponent();
      const emitSpy = jest.fn();
      component.addSend.subscribe(emitSpy);

      await component["onFileSendClick"]();

      expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).toHaveBeenCalledWith(
        FILE_SEND_NUDGE_OPTIONS,
      );
      expect(emitSpy).toHaveBeenCalledWith(SendType.File);
      expect(premiumUpgradeService.promptForPremium).not.toHaveBeenCalled();
    });

    it("does not emit File when the nudge is shown", async () => {
      upgradePathsFlag = true;
      premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mockResolvedValue(false);
      createFreeUserComponent();
      const emitSpy = jest.fn();
      component.addSend.subscribe(emitSpy);

      await component["onFileSendClick"]();

      expect(emitSpy).not.toHaveBeenCalled();
      expect(premiumUpgradeService.promptForPremium).not.toHaveBeenCalled();
    });

    it("uses the legacy premium prompt when the flag is off", async () => {
      createFreeUserComponent();

      await component["onFileSendClick"]();

      expect(premiumUpgradeService.promptForPremium).toHaveBeenCalled();
      expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).not.toHaveBeenCalled();
    });

    it("does not call the nudge for premium users", async () => {
      upgradePathsFlag = true;

      await component["onFileSendClick"]();

      expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).not.toHaveBeenCalled();
    });
  });

  describe("edge cases", () => {
    it("handles null account without errors", () => {
      accountService.activeAccount$ = of(null);

      expect(() => {
        fixture = TestBed.createComponent(NewSendDropdownV2Component);
        component = fixture.componentInstance;
        fixture.detectChanges();
      }).not.toThrow();

      expect(component["hasNoPremium"]()).toBe(true);
    });

    it("handles rapid clicks without race conditions", async () => {
      const emitSpy = jest.fn();
      component.addSend.subscribe(emitSpy);

      // Rapid text send clicks
      component["onTextSendClick"]();
      component["onTextSendClick"]();
      component["onTextSendClick"]();

      expect(emitSpy).toHaveBeenCalledTimes(3);

      // Rapid file send clicks (with premium)
      await Promise.all([
        component["onFileSendClick"](),
        component["onFileSendClick"](),
        component["onFileSendClick"](),
      ]);

      expect(emitSpy).toHaveBeenCalledTimes(6); // 3 text + 3 file
    });

    it("cleans up subscriptions on destroy", () => {
      const subscription = component["hasNoPremium"];

      fixture.destroy();

      // Signal should still exist but component cleanup handled by Angular
      expect(() => subscription()).not.toThrow();
    });
  });
});
