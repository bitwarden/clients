import { TestBed } from "@angular/core/testing";
import { BehaviorSubject, firstValueFrom } from "rxjs";

import { UserId } from "@bitwarden/common/types/guid";
import { SendPolicyService } from "@bitwarden/send-ui";

import { WebPremiumTrialHubFeatures } from "./web-premium-trial-hub-features";

describe("WebPremiumTrialHubFeatures", () => {
  const userId = "user-1" as UserId;
  let disableSend$: BehaviorSubject<boolean>;
  let sut: WebPremiumTrialHubFeatures;

  beforeEach(() => {
    disableSend$ = new BehaviorSubject<boolean>(false);
    TestBed.configureTestingModule({
      providers: [
        WebPremiumTrialHubFeatures,
        { provide: SendPolicyService, useValue: { disableSend$ } },
      ],
    });
    sut = TestBed.inject(WebPremiumTrialHubFeatures);
  });

  it("offers reports, share via link and send files, each at its web vault route", async () => {
    const features = await firstValueFrom(sut.topFeatures$(userId));

    expect(features.map((f) => [f.testId, f.route])).toEqual([
      ["premium-trial-hub-health", ["/reports"]],
      ["premium-trial-hub-share", ["/vault"]],
      ["premium-trial-hub-send", ["/sends"]],
    ]);
  });

  it("leaves out send files when a policy turns Send off", async () => {
    disableSend$.next(true);

    const features = await firstValueFrom(sut.topFeatures$(userId));

    expect(features.map((f) => f.testId)).toEqual([
      "premium-trial-hub-health",
      "premium-trial-hub-share",
    ]);
  });
});
