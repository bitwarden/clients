import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject } from "rxjs";

import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import {
  BillingAccountProfileStateService,
  PremiumTrial,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { UserId } from "@bitwarden/common/types/guid";

import { PremiumTrialFirstRunService } from "./premium-trial-first-run.service";
import { PremiumTrialTourService } from "./premium-trial-tour.service";

describe("PremiumTrialFirstRunService", () => {
  const userId = "00000000-0000-0000-0000-000000000001" as UserId;

  let premiumTrialTourService: MockProxy<PremiumTrialTourService>;
  let activeAccount$: BehaviorSubject<Account | null>;
  let trial$: BehaviorSubject<PremiumTrial | null>;
  let sut: PremiumTrialFirstRunService;

  beforeEach(() => {
    premiumTrialTourService = mock<PremiumTrialTourService>();
    premiumTrialTourService.start.mockResolvedValue();
    activeAccount$ = new BehaviorSubject<Account | null>({ id: userId } as Account);
    trial$ = new BehaviorSubject<PremiumTrial | null>(null);

    TestBed.configureTestingModule({
      providers: [
        PremiumTrialFirstRunService,
        { provide: AccountService, useValue: { activeAccount$ } },
        {
          provide: BillingAccountProfileStateService,
          useValue: { premiumTrial$: () => trial$ },
        },
        { provide: PremiumTrialTourService, useValue: premiumTrialTourService },
      ],
    });
    sut = TestBed.inject(PremiumTrialFirstRunService);
  });

  it("begins the trial tour on an open that showed the result of an import", async () => {
    await sut.promptsOpened(userId, { showedImportResult: true });

    expect(premiumTrialTourService.start).toHaveBeenCalledTimes(1);
    expect(premiumTrialTourService.start).toHaveBeenCalledWith(userId);
  });

  it("does not begin the trial tour when there was no import result to show", async () => {
    await sut.promptsOpened(userId, { showedImportResult: false });

    expect(premiumTrialTourService.start).not.toHaveBeenCalled();
  });

  it("is not ready until the page's first-run prompts are done", async () => {
    expect(sut.ready()).toBe(false);

    await sut.promptsOpened(userId, { showedImportResult: false });

    expect(sut.ready()).toBe(true);
  });

  it("is not ready while the tour is still being started", async () => {
    let started!: () => void;
    premiumTrialTourService.start.mockReturnValue(
      new Promise<void>((resolve) => (started = resolve)),
    );

    const opened = sut.promptsOpened(userId, { showedImportResult: true });
    expect(sut.ready()).toBe(false);

    started();
    await opened;
    expect(sut.ready()).toBe(true);
  });

  it("becomes ready even when the tour fails to start", async () => {
    premiumTrialTourService.start.mockRejectedValue(new Error("state"));

    await expect(sut.promptsOpened(userId, { showedImportResult: true })).rejects.toThrow();

    expect(sut.ready()).toBe(true);
  });

  describe("inTrial", () => {
    const endDate = new Date("2027-01-31T08:30:00.000Z");
    const flush = () => TestBed.tick();

    it("is true while the active user's trial is running", () => {
      trial$.next({ endDate, status: PremiumTrialStatus.Active, daysRemaining: 30 });
      flush();

      expect(sut.inTrial()).toBe(true);
    });

    it.each([
      ["has no trial", null],
      ["has a trial that ended", { endDate, status: PremiumTrialStatus.Ended, daysRemaining: 0 }],
    ])("is false for a user who %s", (_, trial) => {
      trial$.next(trial as PremiumTrial | null);
      flush();

      expect(sut.inTrial()).toBe(false);
    });

    it("is false when no account is active", () => {
      trial$.next({ endDate, status: PremiumTrialStatus.Active, daysRemaining: 30 });
      activeAccount$.next(null);
      flush();

      expect(sut.inTrial()).toBe(false);
    });
  });
});
