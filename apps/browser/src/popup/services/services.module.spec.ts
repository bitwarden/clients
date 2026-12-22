import { APP_INITIALIZER, LOCALE_ID } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { mock } from "jest-mock-extended";

import { PremiumTrialHubFeatures } from "@bitwarden/angular/billing/components/premium-trial";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import { DialogService } from "@bitwarden/components";

import { BrowserPremiumTrialHubFeatures } from "../../billing/popup/premium-trial/browser-premium-trial-hub-features";
import {
  BrowserPremiumTrialChipBerry,
  PremiumTrialBerryService,
} from "../../billing/popup/premium-trial/premium-trial-berry.service";
import { PremiumTrialChipBerry } from "../../billing/popup/premium-trial/premium-trial-chip-berry";
import { OPTIONAL_PREMIUM_TRIAL_BERRY_SERVICE } from "../../billing/popup/premium-trial/premium-trial-menu-berry.component";
import { PremiumTrialProgressService } from "../../billing/popup/premium-trial/premium-trial-progress.service";
import { PremiumTrialTourService } from "../../billing/popup/premium-trial/premium-trial-tour.service";
import { BrowserPremiumUpgradePromptService } from "../../billing/popup/services/browser-premium-upgrade-prompt.service";
import { HealthAccessService } from "../../dirt/health/popup/services/health-access.service";
import { VaultPopupListTableFiltersService } from "../../vault/popup/services/vault-popup-list-table-filters.service";

import { ServicesModule } from "./services.module";

describe("ServicesModule", () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [ServicesModule] });
    // The module's initializers and locale reach the browser runtime, which Jest does not have.
    TestBed.overrideProvider(APP_INITIALIZER, { useValue: [] });
    TestBed.overrideProvider(LOCALE_ID, { useValue: "en-US" });
    TestBed.overrideProvider(ConfigService, { useValue: mock<ConfigService>() });
    TestBed.overrideProvider(DialogService, { useValue: mock<DialogService>() });
    TestBed.overrideProvider(HealthAccessService, { useValue: mock<HealthAccessService>() });
    TestBed.overrideProvider(PremiumTrialBerryService, {
      useValue: mock<PremiumTrialBerryService>(),
    });
    TestBed.overrideProvider(PremiumTrialProgressService, {
      useValue: mock<PremiumTrialProgressService>(),
    });
    TestBed.overrideProvider(PremiumTrialTourService, {
      useValue: mock<PremiumTrialTourService>(),
    });
    TestBed.overrideProvider(VaultPopupListTableFiltersService, {
      useValue: mock<VaultPopupListTableFiltersService>(),
    });
  });

  // The trial chip sits in page headers, and the trial hub it opens is created outside any page.
  // Neither can rely on a page-level provider, so the popup must provide these app-wide. Without
  // them the chip throws when it is constructed and its page does not render.
  it("provides the upgrade prompt service app-wide for the trial chip and hub", () => {
    expect(TestBed.inject(PremiumUpgradePromptService)).toBeInstanceOf(
      BrowserPremiumUpgradePromptService,
    );
  });

  it("provides the trial hub's features app-wide", () => {
    expect(TestBed.inject(PremiumTrialHubFeatures)).toBeInstanceOf(BrowserPremiumTrialHubFeatures);
  });

  it("provides the trial chip's teal dot app-wide", () => {
    // Optional for the chip, so leaving this out would not throw: the dot would just never show.
    expect(TestBed.inject(PremiumTrialChipBerry)).toBeInstanceOf(BrowserPremiumTrialChipBerry);
  });

  it("provides the item menu's teal dots app-wide", () => {
    // Optional for the item menu, so leaving this out would not throw: the dots would never show.
    expect(TestBed.inject(OPTIONAL_PREMIUM_TRIAL_BERRY_SERVICE)).toBe(
      TestBed.inject(PremiumTrialBerryService),
    );
  });
});
