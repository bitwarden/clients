import { TestBed } from "@angular/core/testing";
import { BehaviorSubject, firstValueFrom } from "rxjs";

import { SendType } from "@bitwarden/common/tools/send/types/send-type";
import { UserId } from "@bitwarden/common/types/guid";
import { SendPolicyService } from "@bitwarden/send-ui";

import { HealthAccessService } from "../../../dirt/health/popup/services/health-access.service";

import { BrowserPremiumTrialHubFeatures } from "./browser-premium-trial-hub-features";

describe("BrowserPremiumTrialHubFeatures", () => {
  const userId = "user-1" as UserId;
  let allowedSendTypes$: BehaviorSubject<SendType[]>;
  let disableSend$: BehaviorSubject<boolean>;
  let healthEnabled$: BehaviorSubject<boolean>;
  let sut: BrowserPremiumTrialHubFeatures;

  beforeEach(() => {
    allowedSendTypes$ = new BehaviorSubject<SendType[]>([
      SendType.Text,
      SendType.File,
      SendType.Item,
    ]);
    disableSend$ = new BehaviorSubject<boolean>(false);
    healthEnabled$ = new BehaviorSubject<boolean>(true);
    TestBed.configureTestingModule({
      providers: [
        BrowserPremiumTrialHubFeatures,
        { provide: HealthAccessService, useValue: { healthEnabled$: () => healthEnabled$ } },
        { provide: SendPolicyService, useValue: { allowedSendTypes$, disableSend$ } },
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

  it("leaves out share via link and send files under a policy that turns Send off", async () => {
    disableSend$.next(true);

    expect(await testIds()).toEqual(["premium-trial-hub-health"]);
  });

  it("offers only the Send features the policy's Send types allow", async () => {
    allowedSendTypes$.next([SendType.Text]);

    expect(await testIds()).toEqual(["premium-trial-hub-health"]);

    allowedSendTypes$.next([SendType.Text, SendType.File]);

    expect(await testIds()).toEqual(["premium-trial-hub-health", "premium-trial-hub-send"]);

    allowedSendTypes$.next([SendType.Text, SendType.Item]);

    expect(await testIds()).toEqual(["premium-trial-hub-health", "premium-trial-hub-share"]);
  });

  it("points each feature at its extension tab", async () => {
    const routes = (await firstValueFrom(sut.topFeatures$(userId))).map((f) => f.route);

    expect(routes).toEqual([["/tabs/health"], ["/tabs/vault"], ["/tabs/send"]]);
  });
});
