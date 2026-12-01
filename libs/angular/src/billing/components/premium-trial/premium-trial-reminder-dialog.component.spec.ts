// IntersectionObserver is not available in JSDOM; mock it so DialogComponent scroll detection does not throw.
Object.defineProperty(window, "IntersectionObserver", {
  writable: true,
  configurable: true,
  value: jest.fn().mockImplementation(() => ({
    observe: jest.fn(),
    unobserve: jest.fn(),
    disconnect: jest.fn(),
  })),
});

import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { mock, MockProxy } from "jest-mock-extended";

import { BillingApiServiceAbstraction } from "@bitwarden/common/billing/abstractions/billing-api.service.abstraction";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import { DIALOG_DATA, DialogRef } from "@bitwarden/components";

import { PremiumTrialReminderDialogComponent } from "./premium-trial-reminder-dialog.component";

describe("PremiumTrialReminderDialogComponent", () => {
  let fixture: ComponentFixture<PremiumTrialReminderDialogComponent>;
  let dialogRef: MockProxy<DialogRef>;
  let premiumUpgradePromptService: MockProxy<PremiumUpgradePromptService>;

  const byTestId = (id: string) => fixture.debugElement.query(By.css(`[data-testid="${id}"]`));

  beforeEach(async () => {
    dialogRef = mock<DialogRef>();
    premiumUpgradePromptService = mock<PremiumUpgradePromptService>();
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key, ...args) =>
      [key, ...args.filter((a) => a != null && a !== "")].join(":"),
    );
    const billingApiService = mock<BillingApiServiceAbstraction>();
    billingApiService.getPremiumPlan.mockResolvedValue({ seat: { price: 19.8 } } as any);

    await TestBed.configureTestingModule({
      imports: [PremiumTrialReminderDialogComponent],
      providers: [
        { provide: BillingApiServiceAbstraction, useValue: billingApiService },
        { provide: DIALOG_DATA, useValue: { daysRemaining: 5 } },
        { provide: DialogRef, useValue: dialogRef },
        { provide: I18nService, useValue: i18nService },
        // Provided by the host app's root injector in production.
        { provide: PremiumUpgradePromptService, useValue: premiumUpgradePromptService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(PremiumTrialReminderDialogComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  });

  it("says how many days are left", () => {
    expect(fixture.nativeElement.textContent).toContain("premiumTrialReminderTitle:5");
  });

  it("quotes the monthly price on the upgrade button", () => {
    expect(byTestId("premium-trial-reminder-keep-premium").nativeElement.textContent.trim()).toBe(
      "premiumTrialKeepPremiumPerMonth:$1.65",
    );
  });

  it("closes and opens the upgrade prompt when the user chooses to keep premium", async () => {
    byTestId("premium-trial-reminder-keep-premium").nativeElement.click();
    await fixture.whenStable();

    expect(dialogRef.close).toHaveBeenCalled();
    expect(premiumUpgradePromptService.promptForPremium).toHaveBeenCalled();
  });

  it("does not open the upgrade prompt when the user chooses not now", () => {
    byTestId("premium-trial-reminder-not-now").nativeElement.click();

    expect(premiumUpgradePromptService.promptForPremium).not.toHaveBeenCalled();
  });
});
