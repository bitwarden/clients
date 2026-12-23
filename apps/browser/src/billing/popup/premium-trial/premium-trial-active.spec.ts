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

import { injectPremiumTrialActive } from "./premium-trial-active";

describe("injectPremiumTrialActive", () => {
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
    TestBed.runInInjectionContext(() => injectPremiumTrialActive());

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

  it("is true while the active user's trial is active", () => {
    trials.get(userId)!.next(trial(PremiumTrialStatus.Active));

    expect(create()()).toBe(true);
  });

  it("is false once the trial has ended", () => {
    trials.get(userId)!.next(trial(PremiumTrialStatus.Ended));

    expect(create()()).toBe(false);
  });

  it("is false until the trial has loaded", () => {
    TestBed.overrideProvider(BillingAccountProfileStateService, {
      useValue: { premiumTrial$: () => new Subject<PremiumTrial | null>() },
    });

    expect(create()()).toBe(false);
  });

  it("is false when the user has no trial to report", () => {
    expect(create()()).toBe(false);
  });

  it("is false when no account is active", () => {
    trials.get(userId)!.next(trial(PremiumTrialStatus.Active));
    activeAccount$.next(null);

    expect(create()()).toBe(false);
  });

  it("follows the trial as it ends", () => {
    trials.get(userId)!.next(trial(PremiumTrialStatus.Active));
    const active = create();

    trials.get(userId)!.next(trial(PremiumTrialStatus.Ended));

    expect(active()).toBe(false);
  });

  it("follows the active account when it changes", () => {
    trials.get(userId)!.next(trial(PremiumTrialStatus.Active));
    const active = create();

    activeAccount$.next({ id: otherUserId } as Account);
    trials.get(userId)!.next(trial(PremiumTrialStatus.Active));

    expect(active()).toBe(false);
  });
});
