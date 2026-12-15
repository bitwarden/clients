import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock } from "jest-mock-extended";
import { of } from "rxjs";

import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions";
import { PremiumUpgradeNudgeService } from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { SendApiService } from "@bitwarden/common/tools/send/services/send-api.service.abstraction";
import { SendService } from "@bitwarden/common/tools/send/services/send.service.abstraction";
import { SendType } from "@bitwarden/common/tools/send/types/send-type";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import { DialogService } from "@bitwarden/components";
import { LogService } from "@bitwarden/logging";
import {
  FILE_SEND_NUDGE_OPTIONS,
  SendAddEditDialogComponent,
  SendFormService,
  SendPolicyService,
} from "@bitwarden/send-ui";

import { NewSendDropdownComponent } from "./new-send-dropdown.component";

describe("NewSendDropdownComponent", () => {
  let component: NewSendDropdownComponent;
  let fixture: ComponentFixture<NewSendDropdownComponent>;
  const mockBillingAccountProfileStateService = mock<BillingAccountProfileStateService>();
  const mockAccountService = mock<AccountService>();
  const mockConfigService = mock<ConfigService>();
  const mockI18nService = mock<I18nService>();
  const mockSendService = mock<SendService>();
  const mockPremiumUpgradePromptService = mock<PremiumUpgradePromptService>();
  const mockSendApiService = mock<SendApiService>();
  const mockPolicyService = mock<PolicyService>();
  const mockPremiumUpgradeNudgeService = mock<PremiumUpgradeNudgeService>();
  let upgradePathsFlag: boolean;

  beforeAll(() => {
    mockBillingAccountProfileStateService.hasPremiumFromAnySource$.mockImplementation(() =>
      of(true),
    );
    mockAccountService.activeAccount$ = of({ id: "myTestAccount" } as Account);
    mockConfigService.getFeatureFlag$.mockImplementation((flag) =>
      of(flag === FeatureFlag.PM42214_FeatureBasedUpgradePaths ? upgradePathsFlag : false),
    );
    mockConfigService.getFeatureFlag.mockImplementation(async (flag) =>
      flag === FeatureFlag.PM42214_FeatureBasedUpgradePaths ? upgradePathsFlag : false,
    );
    mockPremiumUpgradePromptService.promptForPremium.mockImplementation(async () => {});
    mockPolicyService.policyAppliesToUser$.mockReturnValue(of(false));
  });

  beforeEach(async () => {
    upgradePathsFlag = false;
    mockPremiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mockReset();
    mockBillingAccountProfileStateService.hasPremiumFromAnySource$.mockImplementation(() =>
      of(true),
    );
    await TestBed.configureTestingModule({
      imports: [NewSendDropdownComponent],
      declarations: [],
      providers: [
        {
          provide: BillingAccountProfileStateService,
          useValue: mockBillingAccountProfileStateService,
        },
        { provide: AccountService, useValue: mockAccountService },
        { provide: ConfigService, useValue: mockConfigService },
        { provide: PremiumUpgradeNudgeService, useValue: mockPremiumUpgradeNudgeService },
        { provide: I18nService, useValue: mockI18nService },
        { provide: SendService, useValue: mockSendService },
        { provide: PremiumUpgradePromptService, useValue: mockPremiumUpgradePromptService },
        { provide: SendApiService, useValue: mockSendApiService },
        { provide: LogService, useValue: mock<LogService>() },
        { provide: SendFormService, useValue: mock<SendFormService>() },
        { provide: PolicyService, useValue: mockPolicyService },
        { provide: OrganizationService, useValue: mock<OrganizationService>() },
        { provide: DialogService, useValue: mock<DialogService>() },
        {
          provide: SendPolicyService,
          useValue: {
            disableSend$: of(false),
            allowedSendTypes$: of([SendType.Text, SendType.File]),
          },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(NewSendDropdownComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("should create", () => {
    expect(component).toBeTruthy();
  });

  it("should open send dialog in drawer", async () => {
    const openSpy = jest.spyOn(SendAddEditDialogComponent, "open");
    const openDrawerSpy = jest.spyOn(SendAddEditDialogComponent, "openDrawer");
    const mockRef = { closed: of({}) };
    openDrawerSpy.mockReturnValue(mockRef as any);

    await component.createSend(SendType.Text);

    expect(openSpy).not.toHaveBeenCalled();
    expect(openDrawerSpy).toHaveBeenCalled();
  });

  describe("File Send for a free user", () => {
    let openDrawerSpy: jest.SpyInstance;

    beforeEach(() => {
      mockBillingAccountProfileStateService.hasPremiumFromAnySource$.mockImplementation(() =>
        of(false),
      );
      openDrawerSpy = jest
        .spyOn(SendAddEditDialogComponent, "openDrawer")
        .mockResolvedValue({ closed: of({}) } as any);
    });

    it("does not open the dialog when the nudge reports no premium and the flag is on", async () => {
      upgradePathsFlag = true;
      mockPremiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mockResolvedValue(false);

      await component.createSend(SendType.File);

      expect(mockPremiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).toHaveBeenCalledWith(
        FILE_SEND_NUDGE_OPTIONS,
      );
      expect(openDrawerSpy).not.toHaveBeenCalled();
    });

    it("opens the dialog when the nudge reports premium and the flag is on", async () => {
      upgradePathsFlag = true;
      mockPremiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mockResolvedValue(true);

      await component.createSend(SendType.File);

      expect(openDrawerSpy).toHaveBeenCalled();
    });

    it("does nothing and skips the nudge when the flag is off", async () => {
      await component.createSend(SendType.File);

      expect(mockPremiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).not.toHaveBeenCalled();
      expect(openDrawerSpy).not.toHaveBeenCalled();
    });

    it("does not call the nudge for Text sends", async () => {
      upgradePathsFlag = true;

      await component.createSend(SendType.Text);

      expect(mockPremiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).not.toHaveBeenCalled();
      expect(openDrawerSpy).toHaveBeenCalled();
    });
  });
});
