import { ChangeDetectionStrategy, Component } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { provideRouter, Router } from "@angular/router";
import { BehaviorSubject, defer, firstValueFrom } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import {
  BillingAccountProfileStateService,
  PremiumTrial,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { FakeStateProvider, mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { Cipher } from "@bitwarden/common/vault/models/domain/cipher";
import { StateProvider } from "@bitwarden/state";

import {
  BrowserPremiumTrialChipBerry,
  PREMIUM_TRIAL_BERRIES_CLEARED,
  PremiumTrialBerry,
  PremiumTrialBerryService,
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
  const { Chip, HealthTab, SendTab, ImportItems } = PremiumTrialBerry;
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
  let ciphers$: BehaviorSubject<Record<string, Cipher>>;
  let progressSubscriptions: number;
  let stateProvider: FakeStateProvider;
  let sut: PremiumTrialBerryService;

  const item = (dates: { deletedDate?: Date; archivedDate?: Date } = {}) =>
    ({ deletedDate: null, archivedDate: null, ...dates }) as unknown as Cipher;
  const vaultHolds = (...items: Cipher[]) =>
    ciphers$.next(Object.fromEntries(items.map((cipher, index) => [`item-${index}`, cipher])));
  const visible = async () => [...(await firstValueFrom(sut.visible$(userId)))];
  const welcomeShown = () =>
    stateProvider.getUser(userId, PREMIUM_TRIAL_WELCOME_SHOWN).update(() => true);
  const coachMarksShown = (...shown: PremiumTrialTourStop[]) =>
    stateProvider.getUser(userId, PREMIUM_TRIAL_TOUR).update(() => ({ started: true, shown }));

  beforeEach(() => {
    trial$ = new BehaviorSubject<PremiumTrial | null>(activeTrial);
    progress$ = new BehaviorSubject<PremiumTrialProgress>(nothingTried);
    ciphers$ = new BehaviorSubject<Record<string, Cipher>>({});
    progressSubscriptions = 0;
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
        { provide: CipherService, useValue: { ciphers$: () => ciphers$ } },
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
    expect(seen.at(-1)).toEqual([Chip, ImportItems]);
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

  it("puts a dot on the chip and on the empty vault's Import items once the welcome has been shown", async () => {
    await welcomeShown();

    expect(await visible()).toEqual([Chip, ImportItems]);
  });

  it("keeps the Import items dot when only the chip's dot has been cleared", async () => {
    await welcomeShown();

    await sut.clear(userId, Chip);

    expect(await visible()).toEqual([ImportItems]);
  });

  it("puts no dot on Import items before the welcome has been shown", async () => {
    expect(await visible()).toEqual([]);
  });

  describe("Import items once the vault has items", () => {
    beforeEach(async () => {
      await welcomeShown();
    });

    it("drops the Import items dot and keeps the chip's when the vault has an item", async () => {
      vaultHolds(item());

      expect(await visible()).toEqual([Chip]);
    });

    it.each([
      ["deleted", { deletedDate: new Date("2026-12-01") }],
      ["archived", { archivedDate: new Date("2026-12-01") }],
    ])("keeps the Import items dot when the only item is %s", async (_, dates) => {
      vaultHolds(item(dates));

      expect(await visible()).toEqual([Chip, ImportItems]);
    });

    it("drops the Import items dot as soon as an item arrives", async () => {
      const seen: PremiumTrialBerry[][] = [];
      const subscription = sut.visible$(userId).subscribe((berries) => seen.push([...berries]));

      vaultHolds(item());
      subscription.unsubscribe();

      expect(seen).toEqual([[Chip, ImportItems], [Chip]]);
    });

    it("moves on to the Health tab's dot once the chip's has gone, with items in the vault", async () => {
      await coachMarksShown(PremiumTrialTourStop.Health);
      vaultHolds(item());

      await sut.clear(userId, Chip);

      expect(await visible()).toEqual([HealthTab]);
    });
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

  it("has no dot for the share via link coach mark, whose target cannot carry one yet", async () => {
    await coachMarksShown(PremiumTrialTourStop.ShareViaLink);

    expect(await visible()).toEqual([]);
  });

  describe("showing dots one step after another", () => {
    it("shows only the chip's and Import items' dots while they are still there", async () => {
      await welcomeShown();
      await coachMarksShown(PremiumTrialTourStop.Health, PremiumTrialTourStop.SendFiles);

      expect(await visible()).toEqual([Chip, ImportItems]);
    });

    it("holds the Health tab's dot back until the chip's and Import items' have both gone", async () => {
      await welcomeShown();
      await coachMarksShown(PremiumTrialTourStop.Health, PremiumTrialTourStop.SendFiles);

      await sut.clear(userId, Chip);
      expect(await visible()).toEqual([ImportItems]);

      await sut.clear(userId, ImportItems);
      expect(await visible()).toEqual([HealthTab]);
    });

    it("moves to the Send tab's dot once the Health tab's has gone", async () => {
      await coachMarksShown(PremiumTrialTourStop.Health, PremiumTrialTourStop.SendFiles);

      await sut.clear(userId, HealthTab);

      expect(await visible()).toEqual([SendTab]);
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
