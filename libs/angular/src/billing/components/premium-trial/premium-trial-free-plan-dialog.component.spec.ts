import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { provideNoopAnimations } from "@angular/platform-browser/animations";
import { mock } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { PremiumTrialFreePlanDialogComponent } from "./premium-trial-free-plan-dialog.component";

describe("PremiumTrialFreePlanDialogComponent", () => {
  let fixture: ComponentFixture<PremiumTrialFreePlanDialogComponent>;

  beforeEach(async () => {
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key, ...args) => {
      const names: Record<string, string> = { settings: "Settings", moreFromBitwarden: "More" };
      if (key === "premiumTrialFreePlanHowToUpgrade") {
        return `To upgrade, go to ${args[0]} and select ${args[1]}.`;
      }
      return names[key] ?? key;
    });

    await TestBed.configureTestingModule({
      imports: [PremiumTrialFreePlanDialogComponent],
      providers: [provideNoopAnimations(), { provide: I18nService, useValue: i18nService }],
    }).compileComponents();

    fixture = TestBed.createComponent(PremiumTrialFreePlanDialogComponent);
    fixture.detectChanges();
  });

  it("shows the upgrade instructions with Settings and More from Bitwarden in bold", () => {
    const instructions = fixture.debugElement.query(
      By.css('[data-testid="premium-trial-free-plan-how-to-upgrade"]'),
    ).nativeElement as HTMLElement;

    expect(instructions.textContent?.replace(/\s+/g, " ").trim()).toBe(
      "To upgrade, go to Settings and select More.",
    );
    expect(
      Array.from(instructions.querySelectorAll(".tw-font-bold")).map((e) => e.textContent),
    ).toEqual(["Settings", "More"]);
  });
});
