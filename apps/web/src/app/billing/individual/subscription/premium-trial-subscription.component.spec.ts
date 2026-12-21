import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { Router } from "@angular/router";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import {
  BillingAccountProfileStateService,
  PremiumTrial,
  PremiumTrialStatus,
} from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { SubscriptionPricingServiceAbstraction } from "@bitwarden/common/billing/abstractions/subscription-pricing.service.abstraction";
import { PersonalSubscriptionPricingTierIds } from "@bitwarden/common/billing/types/subscription-pricing-tier";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { SyncService } from "@bitwarden/common/platform/sync";
import { DialogService } from "@bitwarden/components";
import {
  UnifiedUpgradeDialogComponent,
  UnifiedUpgradeDialogStatus,
  UnifiedUpgradeDialogStep,
} from "@bitwarden/web-vault/app/billing/individual/upgrade/unified-upgrade-dialog/unified-upgrade-dialog.component";

import { PremiumTrialSubscriptionComponent } from "./premium-trial-subscription.component";

describe("PremiumTrialSubscriptionComponent", () => {
  let fixture: ComponentFixture<PremiumTrialSubscriptionComponent>;
  let trial$: BehaviorSubject<PremiumTrial | null>;
  let router: MockProxy<Router>;
  let syncService: MockProxy<SyncService>;
  const account = { id: "user-1" } as Account;

  const endDate = new Date("2027-01-02T12:00:00.000Z");
  const activeTrial = (daysRemaining: number): PremiumTrial => ({
    endDate,
    status: PremiumTrialStatus.Active,
    daysRemaining,
    lengthDays: 30,
  });
  const endedTrial: PremiumTrial = {
    endDate,
    status: PremiumTrialStatus.Ended,
    daysRemaining: 0,
    lengthDays: 30,
  };

  const text = (testId: string) =>
    fixture.debugElement
      .query(By.css(`[data-testid="${testId}"]`))
      ?.nativeElement.textContent.replace(/\s+/g, " ")
      .trim();
  const listItems = () =>
    fixture.debugElement
      .queryAll(By.css('[data-testid="premium-trial-subscription-changes"] li'))
      .map((li) => li.nativeElement.textContent.replace(/\s+/g, " ").trim());

  async function render() {
    const accountService = mock<AccountService>();
    accountService.activeAccount$ = of(account);

    const billingAccountProfileStateService = mock<BillingAccountProfileStateService>();
    billingAccountProfileStateService.premiumTrial$.mockReturnValue(trial$);

    const pricing = mock<SubscriptionPricingServiceAbstraction>();
    (pricing.getPremiumSubscriptionPricingTier$ as jest.Mock).mockReturnValue(
      of({
        id: PersonalSubscriptionPricingTierIds.Premium,
        passwordManager: { annualPrice: 19.8 },
      }),
    );

    const i18nService = mock<I18nService>();
    // The i18n pipe passes its three optional arguments on even when they are not given.
    i18nService.t.mockImplementation((key: string, ...args: unknown[]) =>
      [key, ...args.filter((arg) => arg != null)].join("|"),
    );

    router = mock<Router>();
    syncService = mock<SyncService>();

    await TestBed.configureTestingModule({
      imports: [PremiumTrialSubscriptionComponent],
      providers: [
        { provide: AccountService, useValue: accountService },
        {
          provide: BillingAccountProfileStateService,
          useValue: billingAccountProfileStateService,
        },
        { provide: SubscriptionPricingServiceAbstraction, useValue: pricing },
        { provide: I18nService, useValue: i18nService },
        { provide: PlatformUtilsService, useValue: mock<PlatformUtilsService>() },
        { provide: DialogService, useValue: mock<DialogService>() },
        { provide: Router, useValue: router },
        { provide: SyncService, useValue: syncService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(PremiumTrialSubscriptionComponent);
    fixture.detectChanges();
  }

  beforeEach(() => {
    trial$ = new BehaviorSubject<PremiumTrial | null>(activeTrial(24));
  });

  afterEach(() => jest.restoreAllMocks());

  it("shows the trial's end date, days left and what happens next", async () => {
    await render();

    expect(text("premium-trial-subscription-title")).toBe("premiumTrialSubscriptionTitle");
    expect(text("premium-trial-subscription-badge")).toBe("premiumTrialSubscriptionTrialBadge");
    expect(text("premium-trial-subscription-dates")).toBe(
      "premiumTrialSubscriptionEndsOn|January 2, 2027|24",
    );
    expect(listItems()).toEqual([
      "premiumTrialSubscriptionNoCharge",
      "premiumTrialSubscriptionSwitchToFree|January 2, 2027",
    ]);
  });

  it("shows nothing once the trial no longer applies, as after a purchase", async () => {
    await render();

    trial$.next(null);
    fixture.detectChanges();

    expect(
      fixture.debugElement.query(By.css('[data-testid="premium-trial-subscription-card"]')),
    ).toBeNull();
    expect(fixture.nativeElement.textContent.trim()).toBe("");
  });

  it("says one day is left in its own wording", async () => {
    trial$.next(activeTrial(1));
    await render();

    expect(text("premium-trial-subscription-dates")).toBe(
      "premiumTrialSubscriptionEndsOnOneDay|January 2, 2027",
    );
  });

  it("shows the monthly price and that upgrading ends the trial", async () => {
    await render();

    expect(text("premium-trial-subscription-price")).toBe("premiumTrialSubscriptionPrice|$1.65");
  });

  it("offers Keep Premium during the trial", async () => {
    await render();

    expect(text("premium-trial-subscription-upgrade")).toBe("premiumTrialKeepPremium");
  });

  it("says the trial has ended and what changed, under a plain Ended badge, and offers Upgrade to Premium", async () => {
    trial$.next(endedTrial);
    await render();

    expect(text("premium-trial-subscription-title")).toBe("premiumTrialSubscriptionEndedTitle");
    expect(text("premium-trial-subscription-badge")).toBe("premiumTrialSubscriptionEndedBadge");
    expect(
      fixture.debugElement
        .query(By.css('[data-testid="premium-trial-subscription-badge"]'))
        .nativeElement.querySelector("bit-icon"),
    ).toBeNull();
    expect(text("premium-trial-subscription-dates")).toBe(
      "premiumTrialSubscriptionEndedOn|January 2, 2027",
    );
    expect(text("premium-trial-subscription-price")).toBe(
      "premiumTrialSubscriptionPriceEnded|$1.65",
    );
    expect(text("premium-trial-subscription-upgrade")).toBe("upgradeToPremium");
    expect(listItems()).toEqual([
      "premiumTrialSubscriptionPaused",
      "premiumTrialSubscriptionDataKept",
    ]);
  });

  describe("upgrading", () => {
    const upgradeButton = () =>
      fixture.debugElement.query(By.css('[data-testid="premium-trial-subscription-upgrade"]'))
        .nativeElement;

    const openDialogClosingWith = (result: unknown) =>
      jest
        .spyOn(UnifiedUpgradeDialogComponent, "open")
        .mockReturnValue({ closed: of(result) } as never);

    it("opens the payment step for Premium", async () => {
      const open = openDialogClosingWith(undefined);
      await render();

      upgradeButton().click();
      await fixture.whenStable();

      expect(open.mock.calls[0][1]).toEqual({
        data: {
          account,
          initialStep: UnifiedUpgradeDialogStep.Payment,
          selectedPlan: PersonalSubscriptionPricingTierIds.Premium,
        },
      });
    });

    it("syncs and reloads the page after the upgrade", async () => {
      openDialogClosingWith({ status: UnifiedUpgradeDialogStatus.UpgradedToPremium });
      await render();

      upgradeButton().click();
      await fixture.whenStable();

      expect(syncService.fullSync).toHaveBeenCalledWith(true);
      expect(router.navigate).toHaveBeenCalledWith(["/settings/subscription/user-subscription"], {
        onSameUrlNavigation: "reload",
      });
    });

    it("leaves the page alone when the dialog is closed without upgrading", async () => {
      openDialogClosingWith({ status: UnifiedUpgradeDialogStatus.Closed });
      await render();

      upgradeButton().click();
      await fixture.whenStable();

      expect(syncService.fullSync).not.toHaveBeenCalled();
      expect(router.navigate).not.toHaveBeenCalled();
    });
  });
});
