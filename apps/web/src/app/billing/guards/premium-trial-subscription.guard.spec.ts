import { TestBed } from "@angular/core/testing";
import { Route } from "@angular/router";
import { mock } from "jest-mock-extended";
import { firstValueFrom, Observable, of } from "rxjs";

import { PremiumTrialEndPromptService } from "@bitwarden/angular/billing/components/premium-trial";
import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { SubscriptionPreviewService } from "@bitwarden/web-vault/app/billing/services/subscription-preview.service";

import { premiumTrialSubscriptionGuard } from "./premium-trial-subscription.guard";

describe("premiumTrialSubscriptionGuard", () => {
  let hasAccountSubscription: jest.Mock;

  beforeEach(() => {
    hasAccountSubscription = jest.fn().mockResolvedValue(false);
  });

  const run = (account: Account | null, chipVisible: boolean) => {
    const accountService = mock<AccountService>();
    accountService.activeAccount$ = of(account);
    const premiumTrialEndPromptService = mock<PremiumTrialEndPromptService>();
    premiumTrialEndPromptService.chipVisible$.mockReturnValue(of(chipVisible));

    TestBed.configureTestingModule({
      providers: [
        { provide: AccountService, useValue: accountService },
        { provide: LogService, useValue: mock<LogService>() },
        { provide: PremiumTrialEndPromptService, useValue: premiumTrialEndPromptService },
        { provide: SubscriptionPreviewService, useValue: { hasAccountSubscription } },
      ],
    });

    return TestBed.runInInjectionContext(() =>
      premiumTrialSubscriptionGuard({} as Route, []),
    ) as Observable<boolean>;
  };

  it("matches while the trial pill is shown", async () => {
    expect(await firstValueFrom(run({ id: "user-1" } as Account, true))).toBe(true);
  });

  it("does not match for a user who has a subscription, though the trial pill is shown", async () => {
    hasAccountSubscription.mockResolvedValue(true);

    expect(await firstValueFrom(run({ id: "user-1" } as Account, true))).toBe(false);
  });

  it("matches while the trial pill is shown if the subscription cannot be looked up", async () => {
    hasAccountSubscription.mockRejectedValue(new Error("offline"));

    expect(await firstValueFrom(run({ id: "user-1" } as Account, true))).toBe(true);
  });

  it("does not look up the subscription when the trial pill is not shown", async () => {
    await firstValueFrom(run({ id: "user-1" } as Account, false));

    expect(hasAccountSubscription).not.toHaveBeenCalled();
  });

  it("does not match when the trial pill is not shown", async () => {
    expect(await firstValueFrom(run({ id: "user-1" } as Account, false))).toBe(false);
  });

  it("does not match without an active account", async () => {
    expect(await firstValueFrom(run(null, true))).toBe(false);
  });
});
