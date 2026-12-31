import { Signal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { BehaviorSubject, Subject } from "rxjs";

import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import {
  BillingAccountProfileStateService,
  PremiumTrial,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { UserId } from "@bitwarden/common/types/guid";

import { injectPremiumTrialEnded } from "./premium-trial-ended";

describe("injectPremiumTrialEnded", () => {
  const userId = "user-id" as UserId;
  const otherUserId = "other-user-id" as UserId;

  let activeAccount$: BehaviorSubject<Account | null>;
  let trials: Map<UserId, BehaviorSubject<PremiumTrial | null>>;

  const trial = (status: PremiumTrialStatus): PremiumTrial => ({
    endDate: new Date("2026-01-01T00:00:00Z"),
    status,
    daysRemaining: status === PremiumTrialStatus.Active ? 5 : 0,
    lengthDays: 30,
  });

  const create = (): Signal<boolean> =>
    TestBed.runInInjectionContext(() => injectPremiumTrialEnded());

  beforeEach(() => {
    activeAccount$ = new BehaviorSubject<Account | null>({ id: userId } as Account);
    trials = new Map([
      [userId, new BehaviorSubject<PremiumTrial | null>(null)],
      [otherUserId, new BehaviorSubject<PremiumTrial | null>(null)],
    ]);

    TestBed.configureTestingModule({
      providers: [
        { provide: AccountService, useValue: { activeAccount$ } },
        {
          provide: BillingAccountProfileStateService,
          useValue: { premiumTrial$: (id: UserId) => trials.get(id) },
        },
      ],
    });
  });

  it("is true when the active user's trial has ended", () => {
    trials.get(userId)!.next(trial(PremiumTrialStatus.Ended));

    expect(create()()).toBe(true);
  });

  it("is false while the trial is active", () => {
    trials.get(userId)!.next(trial(PremiumTrialStatus.Active));

    expect(create()()).toBe(false);
  });

  it("is false when the user has no trial to report", () => {
    expect(create()()).toBe(false);
  });

  it("is false when no account is active", () => {
    trials.get(userId)!.next(trial(PremiumTrialStatus.Ended));
    activeAccount$.next(null);

    expect(create()()).toBe(false);
  });

  it("follows the trial as it ends", () => {
    trials.get(userId)!.next(trial(PremiumTrialStatus.Active));
    const ended = create();

    trials.get(userId)!.next(trial(PremiumTrialStatus.Ended));

    expect(ended()).toBe(true);
  });

  it("follows the active account when it changes", () => {
    trials.get(userId)!.next(trial(PremiumTrialStatus.Ended));
    const ended = create();

    activeAccount$.next({ id: otherUserId } as Account);
    trials.get(userId)!.next(trial(PremiumTrialStatus.Ended));

    expect(ended()).toBe(false);
  });

  it("is false until the trial state loads", () => {
    const loading = new Subject<PremiumTrial | null>();
    trials.set(userId, loading as BehaviorSubject<PremiumTrial | null>);
    const ended = create();

    expect(ended()).toBe(false);
    loading.next(trial(PremiumTrialStatus.Ended));
    expect(ended()).toBe(true);
  });

  it("goes back to false when the active account is cleared", () => {
    trials.get(userId)!.next(trial(PremiumTrialStatus.Ended));
    const ended = create();
    expect(ended()).toBe(true);

    activeAccount$.next(null);

    expect(ended()).toBe(false);
  });
});
