import { TestBed } from "@angular/core/testing";
import { BehaviorSubject, firstValueFrom } from "rxjs";

import { UserId } from "@bitwarden/common/types/guid";

import { BrowserPremiumTrialHubFeatures } from "./browser-premium-trial-hub-features";
import {
  PremiumTrialFeature,
  PremiumTrialProgress,
  PremiumTrialProgressService,
} from "./premium-trial-progress.service";

describe("BrowserPremiumTrialHubFeatures", () => {
  const userId = "user-1" as UserId;
  const { Health, ShareViaLink, SendFiles } = PremiumTrialFeature;
  let available$: BehaviorSubject<PremiumTrialFeature[]>;
  let progress$: BehaviorSubject<PremiumTrialProgress>;
  let sut: BrowserPremiumTrialHubFeatures;

  beforeEach(() => {
    available$ = new BehaviorSubject<PremiumTrialFeature[]>([Health, ShareViaLink, SendFiles]);
    progress$ = new BehaviorSubject<PremiumTrialProgress>({
      health: false,
      shareViaLink: false,
      sendFiles: false,
    });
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

  it("marks each feature completed from the user's progress", async () => {
    progress$.next({ health: true, shareViaLink: false, sendFiles: true });

    expect((await topFeatures()).map((f) => f.completed)).toEqual([true, false, true]);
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
    expect(
      explore.slice(2).every((f) => f.learnMoreUrl?.startsWith("https://bitwarden.com/")),
    ).toBe(true);
  });
});
