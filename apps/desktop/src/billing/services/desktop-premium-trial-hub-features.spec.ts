import { TestBed } from "@angular/core/testing";
import { BehaviorSubject, firstValueFrom } from "rxjs";

import { WhoCanAccessType } from "@bitwarden/common/tools/models/send-who-can-access-type";
import { SendType } from "@bitwarden/common/tools/send/types/send-type";
import { UserId } from "@bitwarden/common/types/guid";
import { SendPolicyService } from "@bitwarden/send-ui";

import { DesktopPremiumTrialHubFeatures } from "./desktop-premium-trial-hub-features";

describe("DesktopPremiumTrialHubFeatures", () => {
  const userId = "user-1" as UserId;
  let allowedSendTypes$: BehaviorSubject<SendType[]>;
  let disableSend$: BehaviorSubject<boolean>;
  let whoCanAccess$: BehaviorSubject<WhoCanAccessType | null>;
  let sut: DesktopPremiumTrialHubFeatures;

  beforeEach(() => {
    allowedSendTypes$ = new BehaviorSubject<SendType[]>([
      SendType.Text,
      SendType.File,
      SendType.Item,
    ]);
    disableSend$ = new BehaviorSubject<boolean>(false);
    whoCanAccess$ = new BehaviorSubject<WhoCanAccessType | null>(null);
    TestBed.configureTestingModule({
      providers: [
        DesktopPremiumTrialHubFeatures,
        {
          provide: SendPolicyService,
          useValue: { allowedSendTypes$, disableSend$, whoCanAccess$ },
        },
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

  it("leaves out share via link and send files when a policy turns Send off", async () => {
    disableSend$.next(true);

    const features = await firstValueFrom(sut.topFeatures$(userId));

    expect(features).toEqual([]);
  });

  it("leaves out share via link when a policy does not allow item Sends", async () => {
    allowedSendTypes$.next([SendType.Text, SendType.File]);

    const features = await firstValueFrom(sut.topFeatures$(userId));

    expect(features.map((f) => f.testId)).toEqual(["premium-trial-hub-send"]);
  });

  it("leaves out share via link when a policy requires a password on Sends", async () => {
    whoCanAccess$.next(WhoCanAccessType.PasswordProtected);

    const features = await firstValueFrom(sut.topFeatures$(userId));

    expect(features.map((f) => f.testId)).toEqual(["premium-trial-hub-send"]);
  });

  it("leaves out send files when a policy does not allow file Sends", async () => {
    allowedSendTypes$.next([SendType.Text, SendType.Item]);

    const features = await firstValueFrom(sut.topFeatures$(userId));

    expect(features.map((f) => f.testId)).toEqual(["premium-trial-hub-share"]);
  });
});
