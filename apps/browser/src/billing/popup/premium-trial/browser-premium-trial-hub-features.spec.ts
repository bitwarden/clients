import { TestBed } from "@angular/core/testing";
import { BehaviorSubject, firstValueFrom } from "rxjs";

import { UserId } from "@bitwarden/common/types/guid";

import { BrowserPremiumTrialHubFeatures } from "./browser-premium-trial-hub-features";
import {
  PremiumTrialTourStop,
  PremiumTrialProgress,
  PremiumTrialProgressService,
} from "./premium-trial-progress.service";

describe("BrowserPremiumTrialHubFeatures", () => {
  const userId = "user-1" as UserId;
  const { Health, ShareViaLink, SendFiles } = PremiumTrialTourStop;
  let available$: BehaviorSubject<PremiumTrialTourStop[]>;
  let progress$: BehaviorSubject<PremiumTrialProgress>;
  let sut: BrowserPremiumTrialHubFeatures;

  const nothingTried: PremiumTrialProgress = {
    health: false,
    shareViaLink: false,
    sendFiles: false,
    fileAttachments: false,
    archive: false,
    verificationCodes: false,
  };

  beforeEach(() => {
    available$ = new BehaviorSubject<PremiumTrialTourStop[]>([Health, ShareViaLink, SendFiles]);
    progress$ = new BehaviorSubject<PremiumTrialProgress>(nothingTried);
    TestBed.configureTestingModule({
      providers: [
        BrowserPremiumTrialHubFeatures,
        {
          provide: PremiumTrialProgressService,
          useValue: { availableFeatures$: () => available$, progress$: () => progress$ },
        },
      ],
    });
    sut = TestBed.inject(BrowserPremiumTrialHubFeatures);
  });

  const topFeatures = () => firstValueFrom(sut.topFeatures$(userId));
  const testIds = async () => (await topFeatures()).map((f) => f.testId);

  it("offers Health, share via link and send files when the user can open them all", async () => {
    expect(await testIds()).toEqual([
      "premium-trial-hub-health",
      "premium-trial-hub-share",
      "premium-trial-hub-send",
    ]);
  });

  it("leaves out a feature the user cannot open", async () => {
    available$.next([ShareViaLink, SendFiles]);
    expect(await testIds()).toEqual(["premium-trial-hub-share", "premium-trial-hub-send"]);

    available$.next([Health, SendFiles]);
    expect(await testIds()).toEqual(["premium-trial-hub-health", "premium-trial-hub-send"]);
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
    progress$.next({ ...nothingTried, [tried]: true });

    expect((await topFeatures()).map((f) => f.completed)).toEqual(completed);
  });

  const exploreMore = () => firstValueFrom(sut.exploreMoreFeatures$(userId));

  it("offers the rest of premium to explore, in the designed order", async () => {
    const explore = await exploreMore();

    expect(explore.map((f) => f.titleKey)).toEqual([
      "premiumTrialFileAttachments",
      "premiumTrialArchive",
      "premiumTrialVerificationCodes",
      "premiumTrialEmergencyAccess",
      "premiumTrialPrioritySupport",
    ]);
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

  it("starts with no Explore more row completed", async () => {
    expect((await exploreMore()).map((f) => f.completed)).toEqual([
      false,
      false,
      false,
      undefined,
      undefined,
    ]);
  });

  it.each([
    ["fileAttachments", "premiumTrialFileAttachments"],
    ["archive", "premiumTrialArchive"],
    ["verificationCodes", "premiumTrialVerificationCodes"],
  ] as const)("marks only the %s row completed once it is tried", async (field, titleKey) => {
    progress$.next({ ...nothingTried, [field]: true });

    const completed = (await exploreMore()).filter((f) => f.completed);
    expect(completed.map((f) => f.titleKey)).toEqual([titleKey]);
  });
});
