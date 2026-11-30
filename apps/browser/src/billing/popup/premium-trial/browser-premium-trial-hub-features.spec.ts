import { TestBed } from "@angular/core/testing";
import { BehaviorSubject, firstValueFrom } from "rxjs";

import { UserId } from "@bitwarden/common/types/guid";

import { HealthAccessService } from "../../../dirt/health/popup/services/health-access.service";

import { BrowserPremiumTrialHubFeatures } from "./browser-premium-trial-hub-features";

describe("BrowserPremiumTrialHubFeatures", () => {
  const userId = "user-1" as UserId;
  let healthEnabled$: BehaviorSubject<boolean>;
  let sut: BrowserPremiumTrialHubFeatures;

  beforeEach(() => {
    healthEnabled$ = new BehaviorSubject<boolean>(true);
    TestBed.configureTestingModule({
      providers: [
        BrowserPremiumTrialHubFeatures,
        { provide: HealthAccessService, useValue: { healthEnabled$: () => healthEnabled$ } },
      ],
    });
    sut = TestBed.inject(BrowserPremiumTrialHubFeatures);
  });

  const testIds = async () => (await firstValueFrom(sut.topFeatures$(userId))).map((f) => f.testId);

  it("offers Health, share via link and send files when Health is available", async () => {
    expect(await testIds()).toEqual([
      "premium-trial-hub-health",
      "premium-trial-hub-share",
      "premium-trial-hub-send",
    ]);
  });

  it("leaves out Health when the user cannot open it", async () => {
    // Health is behind its own flag and organization rules. Its route guard would bounce the user.
    healthEnabled$.next(false);

    expect(await testIds()).toEqual(["premium-trial-hub-share", "premium-trial-hub-send"]);
  });

  it("points each feature at its extension tab", async () => {
    const routes = (await firstValueFrom(sut.topFeatures$(userId))).map((f) => f.route);

    expect(routes).toEqual([["/tabs/health"], ["/tabs/vault"], ["/tabs/send"]]);
  });
});
