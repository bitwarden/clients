import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { provideNoopAnimations } from "@angular/platform-browser/animations";
import { mock } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { PremiumTrialFreePlanDialogComponent } from "./premium-trial-free-plan-dialog.component";

describe("PremiumTrialFreePlanDialogComponent", () => {
  let fixture: ComponentFixture<PremiumTrialFreePlanDialogComponent>;
  let howToUpgrade: (...names: unknown[]) => string;
  let names: Record<string, string>;

  beforeEach(async () => {
    howToUpgrade = (settings, more) => `To upgrade, go to ${settings} and select ${more}.`;
    names = { settings: "Settings", moreFromBitwarden: "More", subscription: "Subscription" };
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key, ...args) => {
      if (key === "premiumTrialFreePlanHowToUpgrade") {
        return howToUpgrade(...args);
      }
      return names[key] ?? "";
    });

    await TestBed.configureTestingModule({
      imports: [PremiumTrialFreePlanDialogComponent],
      providers: [provideNoopAnimations(), { provide: I18nService, useValue: i18nService }],
    }).compileComponents();
  });

  const render = () => {
    fixture = TestBed.createComponent(PremiumTrialFreePlanDialogComponent);
    fixture.detectChanges();
  };

  it("shows the upgrade instructions with Settings and More from Bitwarden in bold", () => {
    render();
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

  it("shows the instructions whole on a client that has no Subscription string", () => {
    delete names["subscription"];
    render();

    const parts = fixture.debugElement
      .query(By.css('[data-testid="premium-trial-free-plan-how-to-upgrade"]'))
      .queryAll(By.css("span"))
      .map((e) => (e.nativeElement as HTMLElement).textContent);
    expect(parts).toEqual(["To upgrade, go to ", "Settings", " and select ", "More", "."]);
  });

  it("shows Settings and Subscription in bold on a client whose copy names those", () => {
    howToUpgrade = (settings, _more, subscription) =>
      `To upgrade, go to ${settings} and select ${subscription}.`;
    render();

    const instructions = fixture.debugElement.query(
      By.css('[data-testid="premium-trial-free-plan-how-to-upgrade"]'),
    ).nativeElement as HTMLElement;
    expect(instructions.textContent?.replace(/\s+/g, " ").trim()).toBe(
      "To upgrade, go to Settings and select Subscription.",
    );
    expect(
      Array.from(instructions.querySelectorAll(".tw-font-bold")).map((e) => e.textContent),
    ).toEqual(["Settings", "Subscription"]);
  });

  it("shows plain text on a client whose copy names neither the tab nor the setting", () => {
    howToUpgrade = () => "You can upgrade to Premium at any time.";
    render();

    const instructions = fixture.debugElement.query(
      By.css('[data-testid="premium-trial-free-plan-how-to-upgrade"]'),
    ).nativeElement as HTMLElement;
    expect(instructions.textContent?.replace(/\s+/g, " ").trim()).toBe(
      "You can upgrade to Premium at any time.",
    );
    expect(instructions.querySelectorAll(".tw-font-bold").length).toBe(0);
  });
});
