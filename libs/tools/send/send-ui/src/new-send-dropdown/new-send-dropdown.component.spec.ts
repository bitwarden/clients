import { ComponentFixture, TestBed } from "@angular/core/testing";
import { provideRouter, Router } from "@angular/router";
import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { mockAccountServiceWith } from "@bitwarden/common/spec";
import { SendType } from "@bitwarden/common/tools/send/types/send-type";
import { UserId } from "@bitwarden/common/types/guid";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";

import { SendPolicyService } from "../services/send-policy.service";

import { NewSendDropdownComponent } from "./new-send-dropdown.component";

describe("NewSendDropdownComponent", () => {
  let component: NewSendDropdownComponent;
  let fixture: ComponentFixture<NewSendDropdownComponent>;
  let premiumUpgradePromptService: MockProxy<PremiumUpgradePromptService>;
  let navigate: jest.SpyInstance;

  const userId = "user-123" as UserId;

  const setup = async ({
    upgradePathsEnabled,
    premium,
    allowedSendTypes = [SendType.Text, SendType.File],
  }: {
    upgradePathsEnabled: boolean;
    premium: boolean;
    allowedSendTypes?: SendType[];
  }) => {
    const billingAccountProfileStateService = mock<BillingAccountProfileStateService>();
    billingAccountProfileStateService.hasPremiumFromAnySource$.mockReturnValue(of(premium));
    const configService = mock<ConfigService>();
    configService.getFeatureFlag$.mockReturnValue(of(upgradePathsEnabled));
    configService.getFeatureFlag
      .calledWith(FeatureFlag.PM42214_FeatureBasedUpgradePaths)
      .mockResolvedValue(upgradePathsEnabled);
    premiumUpgradePromptService = mock<PremiumUpgradePromptService>();
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);

    await TestBed.configureTestingModule({
      imports: [NewSendDropdownComponent],
      providers: [
        provideRouter([]),
        {
          provide: BillingAccountProfileStateService,
          useValue: billingAccountProfileStateService,
        },
        { provide: AccountService, useValue: mockAccountServiceWith(userId) },
        { provide: PremiumUpgradePromptService, useValue: premiumUpgradePromptService },
        { provide: ConfigService, useValue: configService },
        { provide: I18nService, useValue: i18nService },
        { provide: SendPolicyService, useValue: { allowedSendTypes$: of(allowedSendTypes) } },
      ],
    }).compileComponents();

    navigate = jest.spyOn(TestBed.inject(Router), "navigate").mockResolvedValue(true);
    fixture = TestBed.createComponent(NewSendDropdownComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
  };

  const clickCreate = async () => {
    fixture.nativeElement.querySelector("button").click();
    await fixture.whenStable();
  };

  const expectNavigationTo = (type: SendType) => {
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith(["/add-send"], {
      queryParams: { type, isNew: true },
    });
  };

  describe("sendFileClick", () => {
    describe("with the upgrade paths flag off", () => {
      it("prompts a free user for Premium without navigating", async () => {
        await setup({ upgradePathsEnabled: false, premium: false });

        await component.sendFileClick();

        expect(premiumUpgradePromptService.promptForPremium).toHaveBeenCalledTimes(1);
        expect(navigate).not.toHaveBeenCalled();
      });

      it("navigates a Premium user to the File Send form without prompting", async () => {
        await setup({ upgradePathsEnabled: false, premium: true });

        await component.sendFileClick();

        expectNavigationTo(SendType.File);
        expect(premiumUpgradePromptService.promptForPremium).not.toHaveBeenCalled();
      });
    });

    describe("with the upgrade paths flag on", () => {
      it("navigates a free user to the File Send form without prompting", async () => {
        await setup({ upgradePathsEnabled: true, premium: false });

        await component.sendFileClick();

        expectNavigationTo(SendType.File);
        expect(premiumUpgradePromptService.promptForPremium).not.toHaveBeenCalled();
      });

      it("navigates a Premium user to the File Send form without prompting", async () => {
        await setup({ upgradePathsEnabled: true, premium: true });

        await component.sendFileClick();

        expectNavigationTo(SendType.File);
        expect(premiumUpgradePromptService.promptForPremium).not.toHaveBeenCalled();
      });
    });
  });

  describe("when only one Send type is allowed", () => {
    it("prompts a free user for Premium when File is the only type and the flag is off", async () => {
      await setup({
        upgradePathsEnabled: false,
        premium: false,
        allowedSendTypes: [SendType.File],
      });

      await clickCreate();

      expect(premiumUpgradePromptService.promptForPremium).toHaveBeenCalledTimes(1);
      expect(navigate).not.toHaveBeenCalled();
    });

    it("navigates a free user to the File Send form when File is the only type and the flag is on", async () => {
      await setup({
        upgradePathsEnabled: true,
        premium: false,
        allowedSendTypes: [SendType.File],
      });

      await clickCreate();

      expectNavigationTo(SendType.File);
      expect(premiumUpgradePromptService.promptForPremium).not.toHaveBeenCalled();
    });

    it("navigates a free user to the Text Send form without prompting when Text is the only type", async () => {
      await setup({
        upgradePathsEnabled: true,
        premium: false,
        allowedSendTypes: [SendType.Text],
      });

      await clickCreate();

      expectNavigationTo(SendType.Text);
      expect(premiumUpgradePromptService.promptForPremium).not.toHaveBeenCalled();
    });
  });
});
