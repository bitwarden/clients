import { APP_INITIALIZER, LOCALE_ID } from "@angular/core";
import { TestBed } from "@angular/core/testing";

import { PremiumTrialHubFeatures } from "@bitwarden/angular/billing/components/premium-trial";

import { DesktopPremiumTrialHubFeatures } from "../billing/services/desktop-premium-trial-hub-features";

describe("OssModule", () => {
  beforeEach(async () => {
    // The module's providers read the Electron preload API when the file is evaluated.
    (global as any).ipc = { platform: {} };
    const { OssModule } = await import("./oss.module");
    TestBed.configureTestingModule({ imports: [OssModule] });
    TestBed.overrideProvider(APP_INITIALIZER, { useValue: [] });
    TestBed.overrideProvider(LOCALE_ID, { useValue: "en-US" });
  });

  it("provides the trial-ended dialog's features app-wide", () => {
    expect(TestBed.inject(PremiumTrialHubFeatures)).toBeInstanceOf(DesktopPremiumTrialHubFeatures);
  });
});
