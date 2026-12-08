import { TestBed } from "@angular/core/testing";
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, UrlTree } from "@angular/router";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, firstValueFrom, Observable, of, toArray } from "rxjs";

import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import {
  PremiumUpgradeNudgeOptions,
  PremiumUpgradeNudgeService,
} from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { UserId } from "@bitwarden/common/types/guid";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";

import { hasPremiumGuard } from "./has-premium.guard";

describe("hasPremiumGuard", () => {
  const route = Object.freeze({}) as ActivatedRouteSnapshot;
  const state = Object.freeze({}) as RouterStateSnapshot;
  const account = { id: "user-id" as UserId } as Account;
  const nudgeOptions: PremiumUpgradeNudgeOptions = {
    titleKey: "titleKey",
    descriptionKey: "descriptionKey",
    unlockedFeatureKeys: ["unlockedFeatureKey"],
  };

  let configService: MockProxy<ConfigService>;
  let premiumUpgradeNudgeService: MockProxy<PremiumUpgradeNudgeService>;
  let premiumUpgradePromptService: MockProxy<PremiumUpgradePromptService>;
  let billingAccountProfileStateService: MockProxy<BillingAccountProfileStateService>;
  let activeAccount$: BehaviorSubject<Account | null>;

  function setFlag(enabled: boolean) {
    configService.getFeatureFlag.mockImplementation(((key: FeatureFlag) =>
      Promise.resolve(
        key === FeatureFlag.PM42214_FeatureBasedUpgradePaths ? enabled : false,
      )) as typeof configService.getFeatureFlag);
  }

  function runGuard(): Observable<boolean | UrlTree> {
    return TestBed.runInInjectionContext(
      () => hasPremiumGuard(nudgeOptions)(route, state) as Observable<boolean | UrlTree>,
    );
  }

  beforeEach(() => {
    configService = mock<ConfigService>();
    premiumUpgradeNudgeService = mock<PremiumUpgradeNudgeService>();
    premiumUpgradePromptService = mock<PremiumUpgradePromptService>();
    premiumUpgradePromptService.promptForPremium.mockResolvedValue();
    billingAccountProfileStateService = mock<BillingAccountProfileStateService>();
    activeAccount$ = new BehaviorSubject<Account | null>(account);

    TestBed.configureTestingModule({
      providers: [
        { provide: Router, useValue: { url: "/" } },
        { provide: AccountService, useValue: { activeAccount$ } },
        { provide: ConfigService, useValue: configService },
        { provide: PremiumUpgradeNudgeService, useValue: premiumUpgradeNudgeService },
        { provide: PremiumUpgradePromptService, useValue: premiumUpgradePromptService },
        {
          provide: BillingAccountProfileStateService,
          useValue: billingAccountProfileStateService,
        },
      ],
    });
  });

  describe("when the feature-based upgrade paths flag is on", () => {
    beforeEach(() => {
      setFlag(true);
    });

    it("allows navigation when the nudge service reports Premium", async () => {
      premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mockResolvedValue(true);

      await expect(firstValueFrom(runGuard())).resolves.toBe(true);
    });

    it("blocks navigation when the nudge service shows the nudge", async () => {
      premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mockResolvedValue(false);

      await expect(firstValueFrom(runGuard())).resolves.toBe(false);
    });

    it("passes the guard's nudge options to the nudge service", async () => {
      premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mockResolvedValue(false);

      await firstValueFrom(runGuard());

      expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).toHaveBeenCalledWith(
        nudgeOptions,
      );
    });

    it("does not show the old premium prompt", async () => {
      premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mockResolvedValue(false);

      await firstValueFrom(runGuard());

      expect(premiumUpgradePromptService.promptForPremium).not.toHaveBeenCalled();
    });

    it("errors without allowing navigation when the nudge service rejects", async () => {
      premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mockRejectedValue(
        new Error("Null or undefined account"),
      );

      await expect(firstValueFrom(runGuard().pipe(toArray()))).rejects.toThrow(
        "Null or undefined account",
      );
    });
  });

  describe("when the feature-based upgrade paths flag is off", () => {
    beforeEach(() => {
      setFlag(false);
    });

    it("allows navigation for a Premium user", async () => {
      billingAccountProfileStateService.hasPremiumFromAnySource$.mockReturnValue(of(true));

      await expect(firstValueFrom(runGuard())).resolves.toBe(true);
      expect(premiumUpgradePromptService.promptForPremium).not.toHaveBeenCalled();
    });

    it("shows the premium prompt and blocks navigation for a free user", async () => {
      billingAccountProfileStateService.hasPremiumFromAnySource$.mockReturnValue(of(false));

      await expect(firstValueFrom(runGuard())).resolves.toBe(false);
      expect(premiumUpgradePromptService.promptForPremium).toHaveBeenCalledTimes(1);
    });

    it("shows the premium prompt and blocks navigation when there is no active account", async () => {
      activeAccount$.next(null);

      await expect(firstValueFrom(runGuard())).resolves.toBe(false);
      expect(premiumUpgradePromptService.promptForPremium).toHaveBeenCalledTimes(1);
    });

    it("does not call the nudge service", async () => {
      billingAccountProfileStateService.hasPremiumFromAnySource$.mockReturnValue(of(false));

      await firstValueFrom(runGuard());

      expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).not.toHaveBeenCalled();
    });
  });
});
