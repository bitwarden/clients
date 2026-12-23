import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { provideNoopAnimations } from "@angular/platform-browser/animations";
import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

import { ClientType } from "@bitwarden/client-type";
import { PremiumUpgradeNudgeService } from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";
import { SubscriptionPricingServiceAbstraction } from "@bitwarden/common/billing/abstractions/subscription-pricing.service.abstraction";
import { PersonalSubscriptionPricingTierIds } from "@bitwarden/common/billing/types/subscription-pricing-tier";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { DIALOG_DATA, DialogRef } from "@bitwarden/components";

import { PremiumTrialReminderDialogComponent } from "./premium-trial-reminder-dialog.component";

describe("PremiumTrialReminderDialogComponent", () => {
  let fixture: ComponentFixture<PremiumTrialReminderDialogComponent>;
  let dialogRef: MockProxy<DialogRef>;
  let premiumUpgradeNudgeService: MockProxy<PremiumUpgradeNudgeService>;

  let clientType: ClientType;

  const byTestId = (id: string) => fixture.debugElement.query(By.css(`[data-testid="${id}"]`));

  beforeEach(async () => {
    clientType = ClientType.Browser;
    dialogRef = mock<DialogRef>({ disableClose: false });
    premiumUpgradeNudgeService = mock<PremiumUpgradeNudgeService>();
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key, ...args) =>
      [key, ...args.filter((a) => a != null && a !== "")].join(":"),
    );

    await TestBed.configureTestingModule({
      imports: [PremiumTrialReminderDialogComponent],
      providers: [
        // The simple dialog fades in.
        provideNoopAnimations(),
        {
          provide: SubscriptionPricingServiceAbstraction,
          useValue: {
            getPremiumSubscriptionPricingTier$: () =>
              of({
                id: PersonalSubscriptionPricingTierIds.Premium,
                passwordManager: { annualPrice: 19.8 },
              }),
          },
        },
        {
          provide: PlatformUtilsService,
          useValue: { isSafari: () => false, getClientType: () => clientType },
        },
        { provide: DIALOG_DATA, useValue: { daysRemaining: 5 } },
        { provide: DialogRef, useValue: dialogRef },
        { provide: I18nService, useValue: i18nService },
        // Provided by the host app's root injector in production.
        { provide: PremiumUpgradeNudgeService, useValue: premiumUpgradeNudgeService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(PremiumTrialReminderDialogComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  });

  it("shows an orange warning icon above the title", () => {
    const icon = fixture.nativeElement.querySelector(".bwi-exclamation-triangle") as HTMLElement;

    expect(icon).not.toBeNull();
    expect(icon.classList).toContain("tw-text-fg-warning");
  });

  it.each([ClientType.Browser, ClientType.Desktop])(
    "marks the upgrade button as leaving the app on %s, where checkout is external",
    async (type) => {
      clientType = type;
      fixture = TestBed.createComponent(PremiumTrialReminderDialogComponent);
      fixture.detectChanges();
      await fixture.whenStable();

      expect(
        byTestId("premium-trial-reminder-keep-premium").nativeElement.querySelector(
          ".bwi-external-link",
        ),
      ).not.toBeNull();
    },
  );

  it("does not mark the upgrade button on web, where the upgrade opens in the app", async () => {
    clientType = ClientType.Web;
    fixture = TestBed.createComponent(PremiumTrialReminderDialogComponent);
    fixture.detectChanges();
    await fixture.whenStable();

    expect(
      byTestId("premium-trial-reminder-keep-premium").nativeElement.querySelector(
        ".bwi-external-link",
      ),
    ).toBeNull();
  });

  it("says how many days are left", () => {
    expect(fixture.nativeElement.textContent).toContain("premiumTrialReminderTitle:5");
  });

  it("quotes the monthly price on the upgrade button", () => {
    expect(byTestId("premium-trial-reminder-keep-premium").nativeElement.textContent.trim()).toBe(
      "premiumTrialKeepPremiumPerMonth:$1.65",
    );
  });

  it("closes and opens Premium checkout when the user chooses to keep premium", async () => {
    byTestId("premium-trial-reminder-keep-premium").nativeElement.click();
    await fixture.whenStable();

    expect(dialogRef.close).toHaveBeenCalled();
    expect(premiumUpgradeNudgeService.openPremiumCheckout).toHaveBeenCalled();
  });

  it("closes and does not open Premium checkout when the user chooses not now", async () => {
    byTestId("premium-trial-reminder-not-now").nativeElement.click();
    await fixture.whenStable();

    expect(dialogRef.close).toHaveBeenCalled();
    expect(premiumUpgradeNudgeService.openPremiumCheckout).not.toHaveBeenCalled();
  });
});
