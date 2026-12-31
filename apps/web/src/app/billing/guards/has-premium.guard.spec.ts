import { ChangeDetectionStrategy, Component } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import {
  ActivatedRouteSnapshot,
  provideRouter,
  Router,
  RouterStateSnapshot,
  UrlTree,
} from "@angular/router";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, firstValueFrom, Observable, of } from "rxjs";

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
import { AnonLayoutWrapperComponent } from "@bitwarden/components";

import { hasPremiumGuard } from "./has-premium.guard";

@Component({ template: "", changeDetection: ChangeDetectionStrategy.OnPush })
class TestPageComponent {}

describe("hasPremiumGuard", () => {
  const route = Object.freeze({}) as ActivatedRouteSnapshot;
  const state = Object.freeze({}) as RouterStateSnapshot;
  const account = { id: "user-id" as UserId } as Account;
  const nudgeOptions: PremiumUpgradeNudgeOptions = {
    titleKey: "titleKey",
    descriptionKey: "descriptionKey",
    unlockedFeatureKeys: ["unlockedFeatureKey"],
  };

  let router: Router;
  let configService: MockProxy<ConfigService>;
  let premiumUpgradeNudgeService: MockProxy<PremiumUpgradeNudgeService>;
  let premiumUpgradePromptService: MockProxy<PremiumUpgradePromptService>;
  let billingAccountProfileStateService: MockProxy<BillingAccountProfileStateService>;
  let activeAccount$: BehaviorSubject<Account | null>;

  function setFlag(enabled: boolean) {
    configService.getFeatureFlag.mockImplementation(async (flag) =>
      flag === FeatureFlag.PM42214_FeatureBasedUpgradePaths ? enabled : false,
    );
  }

  function setPremium(hasPremium: boolean) {
    premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge.mockResolvedValue(hasPremium);
    billingAccountProfileStateService.hasPremiumFromAnySource$.mockReturnValue(of(hasPremium));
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
        provideRouter([
          { path: "", pathMatch: "full", redirectTo: "vault" },
          {
            path: "",
            component: AnonLayoutWrapperComponent,
            children: [
              { path: "login", component: TestPageComponent },
              { path: "lock", component: TestPageComponent },
            ],
          },
          { path: "vault", component: TestPageComponent },
          {
            path: "organizations",
            children: [{ path: "members", component: TestPageComponent }],
          },
          {
            path: "report",
            component: TestPageComponent,
            canActivate: [hasPremiumGuard(nudgeOptions)],
          },
        ]),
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

    router = TestBed.inject(Router);
  });

  describe("when the feature-based upgrade paths flag is on", () => {
    beforeEach(async () => {
      setFlag(true);
      await router.navigateByUrl("/vault");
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

      await expect(firstValueFrom(runGuard())).rejects.toThrow("Null or undefined account");
    });
  });

  describe("when the feature-based upgrade paths flag is off", () => {
    beforeEach(async () => {
      setFlag(false);
      await router.navigateByUrl("/vault");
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

  describe.each([
    { flagState: "on", enabled: true },
    { flagState: "off", enabled: false },
  ])("opening a premium report with the flag $flagState", ({ enabled }) => {
    beforeEach(() => {
      setFlag(enabled);
    });

    it("returns a UrlTree to / when it blocks a free user on /login", async () => {
      setPremium(false);
      await router.navigateByUrl("/login");

      const result = await firstValueFrom(runGuard());

      expect(result).toBeInstanceOf(UrlTree);
      expect(router.serializeUrl(result as UrlTree)).toBe("/");
    });

    it.each(["/login", "/lock?promptBiometric=true"])(
      "sends a blocked free user to the vault from %s",
      async (startUrl) => {
        setPremium(false);
        await router.navigateByUrl(startUrl);

        await router.navigateByUrl("/report");

        expect(router.url).toBe("/vault");
      },
    );

    it("sends a blocked free user to the vault when the report is the first page opened", async () => {
      setPremium(false);

      await router.navigateByUrl("/report");

      expect(router.url).toBe("/vault");
    });

    it.each(["/vault", "/organizations/members"])(
      "keeps a blocked free user on %s",
      async (startUrl) => {
        setPremium(false);
        await router.navigateByUrl(startUrl);

        await router.navigateByUrl("/report");

        expect(router.url).toBe(startUrl);
      },
    );

    it("opens the report for a Premium user coming from /login", async () => {
      setPremium(true);
      await router.navigateByUrl("/login");

      await router.navigateByUrl("/report");

      expect(router.url).toBe("/report");
    });
  });
});
