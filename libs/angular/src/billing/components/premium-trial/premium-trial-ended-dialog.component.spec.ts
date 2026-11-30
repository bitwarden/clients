// IntersectionObserver is not available in JSDOM; mock it so DialogComponent scroll detection doesn't throw.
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

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import { DialogRef } from "@bitwarden/components";

import { PremiumTrialEndedDialogComponent } from "./premium-trial-ended-dialog.component";

describe("PremiumTrialEndedDialogComponent", () => {
  let fixture: ComponentFixture<PremiumTrialEndedDialogComponent>;
  let dialogRef: MockProxy<DialogRef>;
  let premiumUpgradePromptService: MockProxy<PremiumUpgradePromptService>;

  const byTestId = (id: string) => fixture.debugElement.query(By.css(`[data-testid="${id}"]`));

  beforeEach(async () => {
    dialogRef = mock<DialogRef>();
    premiumUpgradePromptService = mock<PremiumUpgradePromptService>();
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key, ...args) => [key, ...args].join(":"));

    await TestBed.configureTestingModule({
      imports: [PremiumTrialEndedDialogComponent],
      providers: [
        { provide: DialogRef, useValue: dialogRef },
        { provide: I18nService, useValue: i18nService },
        // Provided by the host app's root injector in production.
        { provide: PremiumUpgradePromptService, useValue: premiumUpgradePromptService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(PremiumTrialEndedDialogComponent);
    fixture.detectChanges();
  });

  it("says the trial has ended, on day 30 of 30", () => {
    expect(fixture.nativeElement.textContent).toContain("premiumTrialEndedTitle");
    expect(byTestId("premium-trial-ended-day").nativeElement.textContent.trim()).toBe(
      "premiumTrialEndedDay:30:30",
    );
  });

  it("closes and opens the upgrade prompt when the user chooses to keep premium", async () => {
    byTestId("premium-trial-ended-keep-premium").nativeElement.click();
    await fixture.whenStable();

    expect(dialogRef.close).toHaveBeenCalled();
    expect(premiumUpgradePromptService.promptForPremium).toHaveBeenCalled();
  });

  it("does not open the upgrade prompt when the user chooses not now", () => {
    byTestId("premium-trial-ended-not-now").nativeElement.click();

    expect(premiumUpgradePromptService.promptForPremium).not.toHaveBeenCalled();
  });
});
