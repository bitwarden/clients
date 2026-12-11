import { TestBed } from "@angular/core/testing";
import { BehaviorSubject, firstValueFrom } from "rxjs";

import { UserId } from "@bitwarden/common/types/guid";
import { SendPolicyService } from "@bitwarden/send-ui";

import { DesktopPremiumTrialHubFeatures } from "./desktop-premium-trial-hub-features";

describe("DesktopPremiumTrialHubFeatures", () => {
  const userId = "user-1" as UserId;
  let disableSend$: BehaviorSubject<boolean>;
  let sut: DesktopPremiumTrialHubFeatures;

  beforeEach(() => {
    disableSend$ = new BehaviorSubject<boolean>(false);
    TestBed.configureTestingModule({
      providers: [
        DesktopPremiumTrialHubFeatures,
        { provide: SendPolicyService, useValue: { disableSend$ } },
      ],
    });
    sut = TestBed.inject(DesktopPremiumTrialHubFeatures);
  });

  it("offers share via link and send files, each at its desktop route, and no health reports", async () => {
    const features = await firstValueFrom(sut.topFeatures$(userId));

    expect(features.map((f) => [f.testId, f.route])).toEqual([
      ["premium-trial-hub-share", ["/vault"]],
      ["premium-trial-hub-send", ["/send"]],
    ]);
  });

  it("leaves out send files when a policy turns Send off", async () => {
    disableSend$.next(true);

    const features = await firstValueFrom(sut.topFeatures$(userId));

    expect(features.map((f) => f.testId)).toEqual(["premium-trial-hub-share"]);
  });
});
