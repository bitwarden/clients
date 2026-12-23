import { ChangeDetectionStrategy, Component } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { provideRouter, Router } from "@angular/router";
import { mock } from "jest-mock-extended";
import { BehaviorSubject, defer, firstValueFrom } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import {
  BillingAccountProfileStateService,
  PremiumTrial,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { FakeStateProvider, mockAccountServiceWith } from "@bitwarden/common/spec";
import { CipherId, UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { CipherData } from "@bitwarden/common/vault/models/data/cipher.data";
import { StateProvider } from "@bitwarden/state";

import {
  BrowserPremiumTrialChipBerry,
  PREMIUM_TRIAL_BERRIES_CLEARED,
  PREMIUM_TRIAL_POINTED_ITEMS,
  PremiumTrialBerry,
  PremiumTrialBerryService,
  PremiumTrialItemCoachMark,
} from "./premium-trial-berry.service";
import {
  PremiumTrialTourStop,
  PremiumTrialProgress,
  PremiumTrialProgressService,
} from "./premium-trial-progress.service";
import { PREMIUM_TRIAL_TOUR } from "./premium-trial-tour.service";
import { PREMIUM_TRIAL_WELCOME_SHOWN } from "./premium-trial-welcome.service";

@Component({ template: "", changeDetection: ChangeDetectionStrategy.OnPush })
class BlankPageComponent {}

describe("PremiumTrialBerryService", () => {
  const userId = "00000000-0000-0000-0000-000000000001" as UserId;
  const endDate = new Date("2027-01-31T08:30:00.000Z");
  const activeTrial: PremiumTrial = {
    endDate,
    status: PremiumTrialStatus.Active,
    daysRemaining: 30,
    lengthDays: 30,
  };
  const endedTrial: PremiumTrial = {
    endDate,
    status: PremiumTrialStatus.Ended,
    daysRemaining: 0,
    lengthDays: 30,
  };
  const {
    Chip,
    HealthTab,
    SendTab,
    ShareViaLinkMoreOptions,
    AttachmentsMoreOptions,
    AttachmentsEdit,
    ArchiveMoreOptions,
  } = PremiumTrialBerry;
  const itemId = "item-1" as CipherId;
  const otherItemId = "item-2" as CipherId;
  const liveItem = new CipherData();
  const nothingTried: PremiumTrialProgress = {
    health: false,
    shareViaLink: false,
    sendFiles: false,
    fileAttachments: false,
    archive: false,
    verificationCodes: false,
  };

  let trial$: BehaviorSubject<PremiumTrial | null>;
  let progress$: BehaviorSubject<PremiumTrialProgress>;
  let progressSubscriptions: number;
  let ciphers$: BehaviorSubject<Record<CipherId, CipherData>>;
  let ciphersSubscriptions: number;
  let stateProvider: FakeStateProvider;
  let sut: PremiumTrialBerryService;

  const visible = async () => [...(await firstValueFrom(sut.visible$(userId)))];
  const welcomeShown = () =>
    stateProvider.getUser(userId, PREMIUM_TRIAL_WELCOME_SHOWN).update(() => true);
  const coachMarksShown = (...shown: PremiumTrialTourStop[]) =>
    stateProvider.getUser(userId, PREMIUM_TRIAL_TOUR).update(() => ({ started: true, shown }));

  beforeEach(() => {
    trial$ = new BehaviorSubject<PremiumTrial | null>(activeTrial);
    progress$ = new BehaviorSubject<PremiumTrialProgress>(nothingTried);
    progressSubscriptions = 0;
    ciphersSubscriptions = 0;
    ciphers$ = new BehaviorSubject<Record<CipherId, CipherData>>({
      [itemId]: liveItem,
      [otherItemId]: liveItem,
    } as Record<CipherId, CipherData>);
    const cipherService = mock<CipherService>();
    cipherService.ciphers$.mockReturnValue(
      defer(() => {
        ciphersSubscriptions++;
        return ciphers$;
      }),
    );
    const accountService = mockAccountServiceWith(userId);
    stateProvider = new FakeStateProvider(accountService);

    TestBed.configureTestingModule({
      providers: [
        BrowserPremiumTrialChipBerry,
        provideRouter([{ path: "tabs/:tab", component: BlankPageComponent }]),
        { provide: AccountService, useValue: accountService },
        {
          provide: BillingAccountProfileStateService,
          useValue: { premiumTrial$: () => trial$ },
        },
        {
          provide: PremiumTrialProgressService,
          useValue: {
            progress$: () =>
              defer(() => {
                progressSubscriptions++;
                return progress$;
              }),
          },
        },
        { provide: CipherService, useValue: cipherService },
        { provide: StateProvider, useValue: stateProvider },
      ],
    });
    sut = TestBed.inject(PremiumTrialBerryService);
  });

  it("shows no dots to a new trial user who has been shown nothing yet", async () => {
    expect(await visible()).toEqual([]);
  });

  it("shows a dot that becomes due while the popup is open", async () => {
    const seen: PremiumTrialBerry[][] = [];
    const subscription = sut.visible$(userId).subscribe((berries) => seen.push([...berries]));

    await welcomeShown();

    subscription.unsubscribe();
    expect(seen.at(-1)).toEqual([Chip]);
  });

  it("moves the dot from the chip to the Health tab while the popup is open", async () => {
    await welcomeShown();
    await coachMarksShown(PremiumTrialTourStop.Health);
    const seen: PremiumTrialBerry[][] = [];
    const subscription = sut.visible$(userId).subscribe((berries) => seen.push([...berries]));

    await sut.clear(userId, Chip);

    subscription.unsubscribe();
    expect(seen.at(-1)).toEqual([HealthTab]);
  });

  it.each([
    ["is not in a trial", null],
    ["has a trial that ended", endedTrial],
  ])("shows no dots and does not read the progress of a user who %s", async (_, trial) => {
    trial$.next(trial);
    await welcomeShown();
    await coachMarksShown(PremiumTrialTourStop.Health);

    expect(await visible()).toEqual([]);
    // The user's progress reads their items and Sends, which only a running trial needs.
    expect(progressSubscriptions).toBe(0);
  });

  it.each([
    ["is not in a trial", null],
    ["has a trial that ended", endedTrial],
  ])("gives no item menu dots and does not read the items of a user who %s", async (_, trial) => {
    trial$.next(trial);
    await sut.pointAt(userId, PremiumTrialItemCoachMark.Archive, itemId);

    expect(await firstValueFrom(sut.itemMenuDots$(userId))).toEqual({
      due: new Set(),
      pointed: {},
    });
    expect(ciphersSubscriptions).toBe(0);
  });

  it("reads the user's progress once their trial is running", async () => {
    await visible();

    expect(progressSubscriptions).toBe(1);
  });

  it("keeps the same progress subscription when the running trial emits again", () => {
    const subscription = sut.visible$(userId).subscribe();
    trial$.next({ ...activeTrial, daysRemaining: 29 });
    subscription.unsubscribe();

    expect(progressSubscriptions).toBe(1);
  });

  it("puts a dot on the chip once the welcome has been shown", async () => {
    await welcomeShown();

    expect(await visible()).toEqual([Chip]);
  });

  it("puts a dot on the Health tab once its coach mark has been shown", async () => {
    await coachMarksShown(PremiumTrialTourStop.Health);

    expect(await visible()).toEqual([HealthTab]);
  });

  it("puts a dot on the Send tab once the Send coach mark has been shown", async () => {
    await coachMarksShown(PremiumTrialTourStop.Health, PremiumTrialTourStop.SendFiles);
    progress$.next({ ...nothingTried, health: true });

    expect(await visible()).toEqual([SendTab]);
  });

  it('puts no dot on an item\'s "..." before a coach mark has pointed at one', async () => {
    await coachMarksShown(PremiumTrialTourStop.ShareViaLink);

    expect(await visible()).toEqual([]);
  });

  it("puts a dot on the item the share via link coach mark pointed at", async () => {
    await coachMarksShown(PremiumTrialTourStop.ShareViaLink);
    await sut.pointAt(userId, PremiumTrialItemCoachMark.ShareViaLink, itemId);

    expect(await visible()).toEqual([ShareViaLinkMoreOptions]);
  });

  it("puts dots on the item's \"...\" and its menu's Edit once the File attachments coach mark has pointed at it", async () => {
    await sut.pointAt(userId, PremiumTrialItemCoachMark.FileAttachments, itemId);

    expect(await visible()).toEqual([AttachmentsMoreOptions, AttachmentsEdit]);
  });

  it("puts a dot on the item the Archive coach mark pointed at", async () => {
    await sut.pointAt(userId, PremiumTrialItemCoachMark.Archive, itemId);

    expect(await visible()).toEqual([ArchiveMoreOptions]);
  });

  it.each([
    [PremiumTrialItemCoachMark.FileAttachments, "fileAttachments"],
    [PremiumTrialItemCoachMark.Archive, "archive"],
  ] as const)(
    "drops the %s coach mark's dots once the feature has been tried",
    async (coachMark, feature) => {
      await sut.pointAt(userId, coachMark, itemId);
      progress$.next({ ...nothingTried, [feature]: true });

      expect(await visible()).toEqual([]);
    },
  );

  it.each([
    ["deleted", { deletedDate: "2026-12-01T00:00:00Z" }],
    ["archived", { archivedDate: "2026-12-01T00:00:00Z" }],
  ])("drops a coach mark's dots once the item it pointed at is %s", async (_, change) => {
    await sut.pointAt(userId, PremiumTrialItemCoachMark.Archive, itemId);
    ciphers$.next({ [itemId]: { ...liveItem, ...change } } as Record<CipherId, CipherData>);

    expect(await visible()).toEqual([]);
  });

  it.each([
    ["deleted", { deletedDate: "2026-12-01T00:00:00Z" }],
    ["archived", { archivedDate: "2026-12-01T00:00:00Z" }],
  ])(
    "keeps the Edit dot when the item the File attachments coach mark pointed at is %s",
    async (_, change) => {
      await sut.pointAt(userId, PremiumTrialItemCoachMark.FileAttachments, itemId);
      ciphers$.next({ [itemId]: { ...liveItem, ...change } } as Record<CipherId, CipherData>);

      expect(await visible()).toEqual([AttachmentsEdit]);
    },
  );

  it("drops a coach mark's dots once the item it pointed at is gone, so later dots can show", async () => {
    await coachMarksShown(PremiumTrialTourStop.ShareViaLink, PremiumTrialTourStop.SendFiles);
    await sut.pointAt(userId, PremiumTrialItemCoachMark.ShareViaLink, itemId);
    ciphers$.next({});

    expect(await visible()).toEqual([SendTab]);
  });

  it('keeps the File attachments dots when only the "..." dot has been cleared', async () => {
    await sut.pointAt(userId, PremiumTrialItemCoachMark.FileAttachments, itemId);

    await sut.clear(userId, AttachmentsMoreOptions);

    expect(await visible()).toEqual([AttachmentsEdit]);
  });

  it("moves a coach mark's dot to the item it points at when it opens again", async () => {
    await sut.pointAt(userId, PremiumTrialItemCoachMark.Archive, itemId);
    await sut.pointAt(userId, PremiumTrialItemCoachMark.Archive, otherItemId);

    expect(await firstValueFrom(sut.itemMenuDots$(userId))).toEqual({
      due: new Set([ArchiveMoreOptions]),
      pointed: { archive: otherItemId },
    });
  });

  it("gives the item menus the dots due and the item each one belongs on", async () => {
    await sut.pointAt(userId, PremiumTrialItemCoachMark.FileAttachments, itemId);

    expect(await firstValueFrom(sut.itemMenuDots$(userId))).toEqual({
      due: new Set([AttachmentsMoreOptions, AttachmentsEdit]),
      pointed: { fileAttachments: itemId },
    });
  });

  it("gives the item menus only the first step's dots", async () => {
    await sut.pointAt(userId, PremiumTrialItemCoachMark.FileAttachments, itemId);
    await sut.pointAt(userId, PremiumTrialItemCoachMark.Archive, itemId);

    expect((await firstValueFrom(sut.itemMenuDots$(userId))).due).toEqual(
      new Set([AttachmentsMoreOptions, AttachmentsEdit]),
    );
  });

  describe("showing dots one step after another", () => {
    it("shows only the chip's dot while the chip's is still there", async () => {
      await welcomeShown();
      await coachMarksShown(PremiumTrialTourStop.Health, PremiumTrialTourStop.SendFiles);

      expect(await visible()).toEqual([Chip]);
    });

    it("moves to the Health tab's dot once the chip's has gone", async () => {
      await welcomeShown();
      await coachMarksShown(PremiumTrialTourStop.Health, PremiumTrialTourStop.SendFiles);

      await sut.clear(userId, Chip);

      expect(await visible()).toEqual([HealthTab]);
    });

    it("moves to the Send tab's dot once the Health tab's has gone", async () => {
      await coachMarksShown(PremiumTrialTourStop.Health, PremiumTrialTourStop.SendFiles);

      await sut.clear(userId, HealthTab);

      expect(await visible()).toEqual([SendTab]);
    });

    it("keeps the share via link dot waiting behind the Health tab's", async () => {
      await coachMarksShown(PremiumTrialTourStop.Health, PremiumTrialTourStop.ShareViaLink);
      await sut.pointAt(userId, PremiumTrialItemCoachMark.ShareViaLink, itemId);

      expect(await visible()).toEqual([HealthTab]);
      await sut.clear(userId, HealthTab);
      expect(await visible()).toEqual([ShareViaLinkMoreOptions]);
    });

    it("keeps the Send tab's dot waiting behind the share via link dot", async () => {
      await coachMarksShown(PremiumTrialTourStop.ShareViaLink, PremiumTrialTourStop.SendFiles);
      await sut.pointAt(userId, PremiumTrialItemCoachMark.ShareViaLink, itemId);

      expect(await visible()).toEqual([ShareViaLinkMoreOptions]);
      await sut.clear(userId, ShareViaLinkMoreOptions);
      expect(await visible()).toEqual([SendTab]);
    });

    it("keeps the File attachments dots waiting behind the Send tab's", async () => {
      await coachMarksShown(PremiumTrialTourStop.SendFiles);
      await sut.pointAt(userId, PremiumTrialItemCoachMark.FileAttachments, itemId);

      expect(await visible()).toEqual([SendTab]);
      await sut.clear(userId, SendTab);
      expect(await visible()).toEqual([AttachmentsMoreOptions, AttachmentsEdit]);
    });

    it("keeps the Archive dot waiting behind both File attachments dots", async () => {
      await sut.pointAt(userId, PremiumTrialItemCoachMark.FileAttachments, itemId);
      await sut.pointAt(userId, PremiumTrialItemCoachMark.Archive, itemId);

      expect(await visible()).toEqual([AttachmentsMoreOptions, AttachmentsEdit]);
      await sut.clear(userId, AttachmentsMoreOptions);
      expect(await visible()).toEqual([AttachmentsEdit]);
      await sut.clear(userId, AttachmentsEdit);
      expect(await visible()).toEqual([ArchiveMoreOptions]);
    });

    it("moves on when the feature before is tried", async () => {
      await coachMarksShown(PremiumTrialTourStop.Health, PremiumTrialTourStop.SendFiles);
      progress$.next({ ...nothingTried, health: true });

      expect(await visible()).toEqual([SendTab]);
    });
  });

  it("drops a feature's dots once the feature has been tried", async () => {
    await coachMarksShown(PremiumTrialTourStop.Health, PremiumTrialTourStop.SendFiles);
    progress$.next({ ...nothingTried, health: true, sendFiles: true });

    expect(await visible()).toEqual([]);
  });

  it("clears a dot for good, and only that dot", async () => {
    await coachMarksShown(PremiumTrialTourStop.Health, PremiumTrialTourStop.SendFiles);

    await sut.clear(userId, HealthTab);

    expect(await visible()).toEqual([SendTab]);
    expect(
      await firstValueFrom(stateProvider.getUser(userId, PREMIUM_TRIAL_BERRIES_CLEARED).state$),
    ).toEqual([HealthTab]);
  });

  it("records a cleared dot once", async () => {
    await sut.clear(userId, Chip);
    await sut.clear(userId, Chip);

    expect(
      await firstValueFrom(stateProvider.getUser(userId, PREMIUM_TRIAL_BERRIES_CLEARED).state$),
    ).toEqual([Chip]);
  });

  it("remembers the cleared dots through a lock and a logout", () => {
    expect(PREMIUM_TRIAL_BERRIES_CLEARED.clearOn).toEqual([]);
  });

  it.each([
    ["has no trial", null],
    ["has a trial that ended", endedTrial],
  ])("shows no dots to a user who %s", async (_, trial) => {
    await welcomeShown();
    await coachMarksShown(PremiumTrialTourStop.Health);
    trial$.next(trial);

    expect(await visible()).toEqual([]);
  });

  describe("clearForUrl", () => {
    beforeEach(async () => {
      await coachMarksShown(PremiumTrialTourStop.Health, PremiumTrialTourStop.SendFiles);
    });

    it("clears the Health tab's dot on arriving at Health", async () => {
      await sut["clearForUrl"](userId, "/tabs/health");

      expect(await visible()).toEqual([SendTab]);
    });

    it("clears the Send tab's dot on arriving at Send", async () => {
      await sut["clearForUrl"](userId, "/tabs/send");
      await sut["clearForUrl"](userId, "/tabs/health");

      expect(await visible()).toEqual([]);
    });

    it("clears nothing on any other tab", async () => {
      await sut["clearForUrl"](userId, "/tabs/vault");

      expect(await visible()).toEqual([HealthTab]);
    });
  });

  describe("clearTabBerriesOnVisit$", () => {
    beforeEach(async () => {
      await coachMarksShown(PremiumTrialTourStop.Health, PremiumTrialTourStop.SendFiles);
    });

    it("clears the dot of the tab the popup opens on", async () => {
      await TestBed.inject(Router).navigateByUrl("/tabs/health");

      await firstValueFrom(sut.clearTabBerriesOnVisit$);

      expect(await visible()).toEqual([SendTab]);
    });

    it("clears the dot of each tab the user moves to", async () => {
      const subscription = sut.clearTabBerriesOnVisit$.subscribe();

      await TestBed.inject(Router).navigateByUrl("/tabs/health");
      // Each visit is recorded in turn, after the one before it has been written.
      await new Promise((resolve) => setTimeout(resolve, 0));
      subscription.unsubscribe();

      expect(await visible()).toEqual([SendTab]);
    });
  });

  describe("clearForUrl before the dot is due", () => {
    const cleared = () =>
      firstValueFrom(stateProvider.getUser(userId, PREMIUM_TRIAL_BERRIES_CLEARED).state$);

    it("keeps the Health tab's dot for later when Health is visited before its coach mark", async () => {
      await sut["clearForUrl"](userId, "/tabs/health");
      await coachMarksShown(PremiumTrialTourStop.Health);

      expect(await cleared()).toBeNull();
      expect(await visible()).toEqual([HealthTab]);
    });

    it("keeps the Send tab's dot for later when Send is visited before its coach mark", async () => {
      await coachMarksShown(PremiumTrialTourStop.Health);
      await sut["clearForUrl"](userId, "/tabs/send");
      await coachMarksShown(PremiumTrialTourStop.Health, PremiumTrialTourStop.SendFiles);

      expect(await visible()).toEqual([HealthTab]);
      await sut.clear(userId, HealthTab);
      expect(await visible()).toEqual([SendTab]);
    });

    it("records nothing for a user who is not in a trial", async () => {
      trial$.next(null);
      await coachMarksShown(PremiumTrialTourStop.Health, PremiumTrialTourStop.SendFiles);

      await sut["clearForUrl"](userId, "/tabs/send");

      expect(await cleared()).toBeNull();
    });
  });

  describe("BrowserPremiumTrialChipBerry", () => {
    let chipBerry: BrowserPremiumTrialChipBerry;

    beforeEach(() => {
      chipBerry = TestBed.inject(BrowserPremiumTrialChipBerry);
    });

    it("reports the chip's dot", async () => {
      expect(await firstValueFrom(chipBerry.visible$(userId))).toBe(false);

      await welcomeShown();

      expect(await firstValueFrom(chipBerry.visible$(userId))).toBe(true);
    });

    it("clears the chip's dot", async () => {
      await welcomeShown();

      await chipBerry.clear(userId);

      expect(await firstValueFrom(chipBerry.visible$(userId))).toBe(false);
    });
  });
});

describe("PREMIUM_TRIAL_POINTED_ITEMS", () => {
  it("keeps the pointed items through logout", () => {
    expect(PREMIUM_TRIAL_POINTED_ITEMS.clearOn).toEqual([]);
  });
});
