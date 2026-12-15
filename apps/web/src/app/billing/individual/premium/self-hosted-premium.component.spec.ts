import { signal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { ActivatedRoute, Router } from "@angular/router";
import { mock } from "jest-mock-extended";
import { of } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { DialogRef, DialogService, ToastService } from "@bitwarden/components";
import { Vfo1TerminologyService } from "@bitwarden/vault";

import { UpdateLicenseDialogComponent } from "../../shared/update-license-dialog.component";
import { UpdateLicenseDialogResult } from "../../shared/update-license-types";

import { SelfHostedPremiumComponent } from "./self-hosted-premium.component";

describe("SelfHostedPremiumComponent", () => {
  const toastService = mock<ToastService>();
  const vfo1Enabled = signal(false);

  function create(featureBasedUpgradePaths: boolean): SelfHostedPremiumComponent {
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key) => key);
    const configService = mock<ConfigService>();
    configService.getFeatureFlag$.mockImplementation((flag) =>
      of(flag === FeatureFlag.PM42214_FeatureBasedUpgradePaths && featureBasedUpgradePaths),
    );
    const billingAccountProfileStateService = mock<BillingAccountProfileStateService>();
    billingAccountProfileStateService.hasPremiumPersonally$.mockReturnValue(of(false));
    billingAccountProfileStateService.hasPremiumFromAnyOrganization$.mockReturnValue(of(false));

    TestBed.configureTestingModule({
      imports: [SelfHostedPremiumComponent],
      providers: [
        { provide: AccountService, useValue: { activeAccount$: of({ id: "user-id" }) } },
        { provide: ActivatedRoute, useValue: {} },
        { provide: BillingAccountProfileStateService, useValue: billingAccountProfileStateService },
        { provide: ConfigService, useValue: configService },
        { provide: DialogService, useValue: mock<DialogService>() },
        { provide: EnvironmentService, useValue: { cloudWebVaultUrl$: of("https://cloud") } },
        { provide: I18nService, useValue: i18nService },
        { provide: Router, useValue: { navigate: jest.fn().mockResolvedValue(true) } },
        { provide: ToastService, useValue: toastService },
        { provide: Vfo1TerminologyService, useValue: { enabled: vfo1Enabled } },
      ],
    }).overrideComponent(SelfHostedPremiumComponent, { set: { template: "", imports: [] } });

    return TestBed.createComponent(SelfHostedPremiumComponent).componentInstance;
  }

  beforeEach(() => {
    jest.clearAllMocks();
    vfo1Enabled.set(false);
    jest.spyOn(UpdateLicenseDialogComponent, "open").mockReturnValue({
      closed: of(UpdateLicenseDialogResult.Updated),
    } as unknown as DialogRef<UpdateLicenseDialogResult>);
  });

  describe("with the feature-based upgrade paths flag on", () => {
    let component: SelfHostedPremiumComponent;

    beforeEach(() => {
      component = create(true);
    });

    it("lists the new Premium features", () => {
      expect(component["premiumFeatures"]()).toEqual([
        "builtInVerificationCodes",
        "reportsOnRiskyPasswords",
        "secureFileStorageAndSharing",
        "trustedEmergencyContacts",
        "prioritySupport247",
      ]);
    });

    it("lists the new Families features with collections wording when VFO1 is off", () => {
      expect(component["familiesFeatures"]()).toEqual([
        "premiumAccountsV2",
        "familiesUnlimitedSharingWithMembers",
        "familiesUnlimitedCollections",
        "familiesSharedStorage",
      ]);
    });

    it("lists unlimited shared folders when VFO1 is on", () => {
      vfo1Enabled.set(true);

      expect(component["familiesFeatures"]()[2]).toBe("unlimitedSharedFolders");
    });

    it("shows 'upgradedToPremium' after a license upload", async () => {
      await component["openUploadLicenseDialog"]();

      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "success",
        title: "",
        message: "upgradedToPremium",
      });
    });
  });

  describe("with the feature-based upgrade paths flag off", () => {
    let component: SelfHostedPremiumComponent;

    beforeEach(() => {
      component = create(false);
    });

    it("lists the original Premium features", () => {
      expect(component["premiumFeatures"]()).toEqual([
        "builtInAuthenticator",
        "secureFileStorage",
        "emergencyAccess",
        "breachMonitoring",
        "andMoreFeatures",
      ]);
    });

    it("lists the original Families features", () => {
      expect(component["familiesFeatures"]()).toEqual([
        "premiumAccounts",
        "familiesUnlimitedSharing",
        "familiesUnlimitedCollections",
        "familiesSharedStorage",
      ]);
    });

    it("lists the original shared folders wording when VFO1 is on", () => {
      vfo1Enabled.set(true);

      expect(component["familiesFeatures"]()[2]).toBe("familiesUnlimitedSharedFolders");
    });

    it("shows 'premiumUpdated' after a license upload", async () => {
      await component["openUploadLicenseDialog"]();

      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "success",
        title: "",
        message: "premiumUpdated",
      });
    });
  });
});
