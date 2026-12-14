import { TestBed } from "@angular/core/testing";
import { mock } from "jest-mock-extended";
import { BehaviorSubject, firstValueFrom } from "rxjs";

import {
  BillingAccountProfileStateService,
  PremiumTrial,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { UserId } from "@bitwarden/common/types/guid";

import { PremiumTrialEmptyVaultService } from "./premium-trial-empty-vault.service";

describe("PremiumTrialEmptyVaultService", () => {
  const userId = "00000000-0000-0000-0000-000000000001" as UserId;
  const endDate = new Date("2027-01-31T08:30:00.000Z");
  const trialWith = (status: PremiumTrialStatus): PremiumTrial => ({
    endDate,
    status,
    daysRemaining: 30,
    lengthDays: 30,
  });

  let trial$: BehaviorSubject<PremiumTrial | null>;
  let sut: PremiumTrialEmptyVaultService;

  const copy = () => firstValueFrom(sut.copy$(userId));

  beforeEach(() => {
    trial$ = new BehaviorSubject<PremiumTrial | null>(trialWith(PremiumTrialStatus.Active));

    TestBed.configureTestingModule({
      providers: [
        {
          provide: BillingAccountProfileStateService,
          useValue: mock<BillingAccountProfileStateService>({ premiumTrial$: () => trial$ }),
        },
        { provide: I18nService, useValue: { t: (key: string) => key } },
      ],
    });
    sut = TestBed.inject(PremiumTrialEmptyVaultService);
  });

  it("words the empty vault for a user whose trial is running", async () => {
    expect(await copy()).toEqual({
      title: "premiumTrialEmptyVaultTitle",
      description: "premiumTrialEmptyVaultDescription",
    });
  });

  it.each([
    ["has no trial", null],
    ["has a trial that ended", trialWith(PremiumTrialStatus.Ended)],
  ])("gives no wording to a user who %s", async (_, trial) => {
    trial$.next(trial);

    expect(await copy()).toBeNull();
  });
});
