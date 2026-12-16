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
import { DIALOG_DATA, DialogRef } from "@bitwarden/components";

import {
  PremiumTrialWelcomeDialogComponent,
  PremiumTrialWelcomeResult,
} from "./premium-trial-welcome-dialog.component";

describe("PremiumTrialWelcomeDialogComponent", () => {
  let fixture: ComponentFixture<PremiumTrialWelcomeDialogComponent>;
  let dialogRef: MockProxy<DialogRef<PremiumTrialWelcomeResult>>;

  const byTestId = (id: string) => fixture.debugElement.query(By.css(`[data-testid="${id}"]`));

  beforeEach(async () => {
    dialogRef = mock<DialogRef<PremiumTrialWelcomeResult>>();
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key, ...args) => [key, ...args].join(":"));

    await TestBed.configureTestingModule({
      imports: [PremiumTrialWelcomeDialogComponent],
      providers: [
        { provide: DialogRef, useValue: dialogRef },
        { provide: DIALOG_DATA, useValue: { lengthDays: 14 } },
        { provide: I18nService, useValue: i18nService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(PremiumTrialWelcomeDialogComponent);
    fixture.detectChanges();
  });

  it("says premium is unlocked for the length of the trial", () => {
    // The i18n pipe always passes three arguments; the unused ones are empty.
    expect(byTestId("premium-trial-welcome-body").nativeElement.textContent.trim()).toMatch(
      /^premiumTrialWelcomeBody:14(:|$)/,
    );
  });

  it("closes with the import choice", () => {
    byTestId("premium-trial-welcome-import").nativeElement.click();

    expect(dialogRef.close).toHaveBeenCalledWith(PremiumTrialWelcomeResult.ImportItems);
  });

  it("closes with the add item choice", () => {
    byTestId("premium-trial-welcome-add-item").nativeElement.click();

    expect(dialogRef.close).toHaveBeenCalledWith(PremiumTrialWelcomeResult.AddItem);
  });
});
