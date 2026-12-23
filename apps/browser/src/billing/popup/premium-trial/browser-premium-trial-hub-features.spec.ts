import { TestBed } from "@angular/core/testing";
import { BehaviorSubject, firstValueFrom } from "rxjs";

import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { WhoCanAccessType } from "@bitwarden/common/tools/models/send-who-can-access-type";
import { SendType } from "@bitwarden/common/tools/send/types/send-type";
import { UserId } from "@bitwarden/common/types/guid";
import { SendPolicyService } from "@bitwarden/send-ui";

import { HealthAccessService } from "../../../dirt/health/popup/services/health-access.service";

import { BrowserPremiumTrialHubFeatures } from "./browser-premium-trial-hub-features";
import {
  PremiumTrialProgress,
  PremiumTrialProgressService,
} from "./premium-trial-progress.service";

describe("BrowserPremiumTrialHubFeatures", () => {
  const userId = "user-1" as UserId;
  let allowedSendTypes$: BehaviorSubject<SendType[]>;
  let disableSend$: BehaviorSubject<boolean>;
  let healthEnabled$: BehaviorSubject<boolean>;
  let sharingEnabled$: BehaviorSubject<boolean>;
  let whoCanAccess$: BehaviorSubject<WhoCanAccessType | null>;
  let getFeatureFlag$: jest.Mock;
  let progress$: BehaviorSubject<PremiumTrialProgress>;
  let sut: BrowserPremiumTrialHubFeatures;

  beforeEach(() => {
    allowedSendTypes$ = new BehaviorSubject<SendType[]>([
      SendType.Text,
      SendType.File,
      SendType.Item,
    ]);
    disableSend$ = new BehaviorSubject<boolean>(false);
    healthEnabled$ = new BehaviorSubject<boolean>(true);
    sharingEnabled$ = new BehaviorSubject<boolean>(true);
    whoCanAccess$ = new BehaviorSubject<WhoCanAccessType | null>(null);
    getFeatureFlag$ = jest.fn().mockReturnValue(sharingEnabled$);
    progress$ = new BehaviorSubject<PremiumTrialProgress>({
      health: false,
      shareViaLink: false,
      sendFiles: false,
    });
    TestBed.configureTestingModule({
      providers: [
        BrowserPremiumTrialHubFeatures,
        { provide: ConfigService, useValue: { getFeatureFlag$ } },
        { provide: HealthAccessService, useValue: { healthEnabled$: () => healthEnabled$ } },
        { provide: PremiumTrialProgressService, useValue: { progress$: () => progress$ } },
        {
          provide: SendPolicyService,
          useValue: { allowedSendTypes$, disableSend$, whoCanAccess$ },
        },
      ],
    });
    sut = TestBed.inject(BrowserPremiumTrialHubFeatures);
  });

  const topFeatures = () => firstValueFrom(sut.topFeatures$(userId));
  const testIds = async () => (await topFeatures()).map((f) => f.testId);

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

  it("leaves out share via link while sharing an item by link is behind its flag", async () => {
    sharingEnabled$.next(false);

    expect(await testIds()).toEqual(["premium-trial-hub-health", "premium-trial-hub-send"]);
    expect(getFeatureFlag$).toHaveBeenCalledWith(FeatureFlag.PM34203TemporaryItemSharing);
  });

  it("leaves out share via link and send files under a policy that turns Send off", async () => {
    disableSend$.next(true);

    expect(await testIds()).toEqual(["premium-trial-hub-health"]);
  });

  it("leaves out share via link when a policy does not allow item Sends", async () => {
    allowedSendTypes$.next([SendType.Text, SendType.File]);

    expect(await testIds()).toEqual(["premium-trial-hub-health", "premium-trial-hub-send"]);
  });

  it("leaves out share via link when a policy requires a password on Sends", async () => {
    whoCanAccess$.next(WhoCanAccessType.PasswordProtected);

    expect(await testIds()).toEqual(["premium-trial-hub-health", "premium-trial-hub-send"]);
  });

  it("leaves out send files when a policy does not allow file Sends", async () => {
    allowedSendTypes$.next([SendType.Text, SendType.Item]);

    expect(await testIds()).toEqual(["premium-trial-hub-health", "premium-trial-hub-share"]);
  });

  it("points each feature at its extension tab", async () => {
    const routes = (await topFeatures()).map((f) => f.route);

    expect(routes).toEqual([["/tabs/health"], ["/tabs/vault"], ["/tabs/send"]]);
  });

  it("marks nothing completed before the user has tried anything", async () => {
    expect((await topFeatures()).map((f) => f.completed)).toEqual([false, false, false]);
  });

  it.each([
    ["health", [true, false, false]],
    ["shareViaLink", [false, true, false]],
    ["sendFiles", [false, false, true]],
  ])("marks only the matching feature completed when %s was tried", async (tried, completed) => {
    progress$.next({ health: false, shareViaLink: false, sendFiles: false, [tried]: true });

    expect((await topFeatures()).map((f) => f.completed)).toEqual(completed);
  });

  it("offers the rest of premium to explore, in the designed order", async () => {
    const explore = await firstValueFrom(sut.exploreMoreFeatures$());

    expect(explore.map((f) => f.titleKey)).toEqual([
      "premiumTrialFileAttachments",
      "premiumTrialArchive",
      "premiumTrialVerificationCodes",
      "premiumTrialEmergencyAccess",
      "premiumTrialPrioritySupport",
    ]);
    // The two that can be tried in the extension lead somewhere; the rest link to help.
    expect(explore.map((f) => f.route)).toEqual([
      ["/tabs/vault"],
      ["/archive"],
      undefined,
      undefined,
      undefined,
    ]);
    expect(explore.map((f) => f.learnMoreUrl)).toEqual([
      undefined,
      undefined,
      "https://bitwarden.com/help/integrated-authenticator/",
      "https://bitwarden.com/help/emergency-access/",
      "https://bitwarden.com/contact/",
    ]);
  });
});
