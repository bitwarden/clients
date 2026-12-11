import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, firstValueFrom } from "rxjs";

import { UserId } from "@bitwarden/common/types/guid";

import { VaultPopupItemsService } from "../../../vault/popup/services/vault-popup-items.service";
import { VaultPopupListFiltersService } from "../../../vault/popup/services/vault-popup-list-filters.service";
import { VaultPopupListTableFiltersService } from "../../../vault/popup/services/vault-popup-list-table-filters.service";

import { BrowserPremiumTrialHubFeatures } from "./browser-premium-trial-hub-features";
import {
  PremiumTrialTourStop,
  PremiumTrialProgress,
  PremiumTrialProgressService,
} from "./premium-trial-progress.service";
import {
  PremiumTrialExploreCoachMark,
  PremiumTrialTourService,
} from "./premium-trial-tour.service";

describe("BrowserPremiumTrialHubFeatures", () => {
  const userId = "user-1" as UserId;
  const { Health, ShareViaLink, SendFiles } = PremiumTrialTourStop;
  let available$: BehaviorSubject<PremiumTrialTourStop[]>;
  let progress$: BehaviorSubject<PremiumTrialProgress>;
  let premiumTrialTourService: MockProxy<PremiumTrialTourService>;
  let vaultPopupItemsService: MockProxy<VaultPopupItemsService>;
  let vaultPopupListFiltersService: MockProxy<VaultPopupListFiltersService>;
  let vaultPopupListTableFiltersService: MockProxy<VaultPopupListTableFiltersService>;
  let sut: BrowserPremiumTrialHubFeatures;

  const nothingTried: PremiumTrialProgress = {
    health: false,
    shareViaLink: false,
    sendFiles: false,
    fileAttachments: false,
    archive: false,
  };

  beforeEach(() => {
    available$ = new BehaviorSubject<PremiumTrialTourStop[]>([Health, ShareViaLink, SendFiles]);
    progress$ = new BehaviorSubject<PremiumTrialProgress>(nothingTried);
    premiumTrialTourService = mock<PremiumTrialTourService>();
    vaultPopupItemsService = mock<VaultPopupItemsService>();
    vaultPopupListFiltersService = mock<VaultPopupListFiltersService>();
    vaultPopupListTableFiltersService = mock<VaultPopupListTableFiltersService>();
    vaultPopupListTableFiltersService.clearFilters.mockResolvedValue();
    TestBed.configureTestingModule({
      providers: [
        BrowserPremiumTrialHubFeatures,
        {
          provide: PremiumTrialProgressService,
          useValue: { availableFeatures$: () => available$, progress$: () => progress$ },
        },
        { provide: PremiumTrialTourService, useValue: premiumTrialTourService },
        { provide: VaultPopupItemsService, useValue: vaultPopupItemsService },
        { provide: VaultPopupListFiltersService, useValue: vaultPopupListFiltersService },
        {
          provide: VaultPopupListTableFiltersService,
          useValue: vaultPopupListTableFiltersService,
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
    progress$.next({ ...nothingTried, health: true, sendFiles: true });

    expect((await topFeatures()).map((f) => f.completed)).toEqual([true, false, true]);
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
    // The two that can be tried in the extension lead to the vault, where each is reached from an
    // item's menu; the rest link to help.
    expect(explore.map((f) => f.route)).toEqual([
      ["/tabs/vault"],
      ["/tabs/vault"],
      undefined,
      undefined,
      undefined,
    ]);
    expect(
      explore.slice(2).every((f) => f.learnMoreUrl?.startsWith("https://bitwarden.com/")),
    ).toBe(true);
  });

  it.each([
    ["file attachments", 0, PremiumTrialExploreCoachMark.FileAttachments],
    ["archive", 1, PremiumTrialExploreCoachMark.Archive],
  ])("asks for the %s coach mark when the feature is selected", async (_, index, coachMark) => {
    const feature = (await exploreMore())[index];

    await sut.openExploreFeature(feature);

    expect(premiumTrialTourService.request).toHaveBeenCalledWith(coachMark);
  });

  it.each([
    ["file attachments", 0],
    ["archive", 1],
  ])(
    "clears the vault's search and filters before asking for the %s coach mark",
    async (_, index) => {
      const feature = (await exploreMore())[index];

      await sut.openExploreFeature(feature);

      // A search or filter with no matches would leave the coach mark no item to point at.
      expect(vaultPopupItemsService.applyFilter).toHaveBeenCalledWith("");
      expect(vaultPopupItemsService.applyScopedFilter).toHaveBeenCalledWith("");
      expect(vaultPopupListFiltersService.resetFilterForm).toHaveBeenCalled();
      // The redesigned vault (VFO1) keeps its chips apart from the legacy filter form.
      expect(vaultPopupListTableFiltersService.clearFilters).toHaveBeenCalled();
      expect(vaultPopupListFiltersService.resetFilterForm.mock.invocationCallOrder[0]).toBeLessThan(
        premiumTrialTourService.request.mock.invocationCallOrder[0],
      );
    },
  );

  it("asks for no coach mark for a feature that is only read about", async () => {
    const [, , ...learnMore] = await exploreMore();

    await Promise.all(learnMore.map((feature) => sut.openExploreFeature(feature)));

    expect(premiumTrialTourService.request).not.toHaveBeenCalled();
    // Reading about a feature leaves the user's search and filters as they were.
    expect(vaultPopupItemsService.applyFilter).not.toHaveBeenCalled();
    expect(vaultPopupListFiltersService.resetFilterForm).not.toHaveBeenCalled();
    expect(vaultPopupListTableFiltersService.clearFilters).not.toHaveBeenCalled();
  });

  it("marks file attachments and archive completed from the user's progress", async () => {
    expect((await exploreMore()).map((f) => f.completed)).toEqual([
      false,
      false,
      undefined,
      undefined,
      undefined,
    ]);

    progress$.next({ ...nothingTried, archive: true });

    expect((await exploreMore()).slice(0, 2).map((f) => f.completed)).toEqual([false, true]);
  });
});
