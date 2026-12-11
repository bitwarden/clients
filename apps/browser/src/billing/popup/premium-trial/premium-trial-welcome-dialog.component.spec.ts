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

  it("stacks its two choices at full width, import first", () => {
    const actions = byTestId("premium-trial-welcome-actions").nativeElement;
    const buttons = [...actions.querySelectorAll("button")] as HTMLButtonElement[];

    expect(actions.classList).toContain("tw-flex-col");
    expect(buttons.map((button) => button.getAttribute("data-testid"))).toEqual([
      "premium-trial-welcome-import",
      "premium-trial-welcome-add-item",
    ]);
    buttons.forEach((button) => expect(button.classList).toContain("tw-w-full"));
  });

  it("stays within the window and scrolls, so a short window can reach the buttons", () => {
    const sheet = byTestId("premium-trial-welcome-sheet").nativeElement as HTMLElement;

    expect(fixture.nativeElement.classList).toContain("tw-max-h-[90vh]");
    expect(sheet.classList).toContain("tw-min-h-0");
    expect(sheet.classList).toContain("tw-overflow-y-auto");
    expect(sheet.contains(byTestId("premium-trial-welcome-actions").nativeElement)).toBe(true);
  });

  it("puts the illustration above the title, as the first thing in the sheet", () => {
    const illustration = byTestId("premium-trial-welcome-illustration").nativeElement;
    const title = byTestId("premium-trial-welcome-title").nativeElement;

    expect(illustration.parentElement.firstElementChild).toBe(illustration);
    expect(
      illustration.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(title.textContent.trim()).toMatch(/^premiumTrialWelcomeTitle/);
  });

  it("names the dialog after its title", async () => {
    // The dialog service wraps the component in the element that has the dialog role.
    const container = document.createElement("div");
    container.setAttribute("role", "dialog");
    document.body.appendChild(container);
    const wrapped = TestBed.createComponent(PremiumTrialWelcomeDialogComponent);
    container.appendChild(wrapped.nativeElement);
    wrapped.detectChanges();
    await wrapped.whenStable();

    const title = wrapped.debugElement.query(By.css('[data-testid="premium-trial-welcome-title"]'));
    expect(container.getAttribute("aria-labelledby")).toBe(title.nativeElement.id);
    container.remove();
  });

  it("closes with no choice from the close button", () => {
    byTestId("premium-trial-welcome-close").nativeElement.click();

    expect(dialogRef.close).toHaveBeenCalledWith();
  });

  it("closes with the import choice", () => {
    byTestId("premium-trial-welcome-import").nativeElement.click();

    expect(dialogRef.close).toHaveBeenCalledWith(PremiumTrialWelcomeResult.ImportItems);
  });

  it("closes with the add item choice", () => {
    byTestId("premium-trial-welcome-add-item").nativeElement.click();

    expect(dialogRef.close).toHaveBeenCalledWith(PremiumTrialWelcomeResult.AddItem);
  });

  it("shows the vault illustration", () => {
    const illustration = byTestId("premium-trial-welcome-illustration").nativeElement;

    expect(illustration.querySelector("svg")).not.toBeNull();
    // Drawn with the theme's illustration colours, so it follows light and dark mode.
    expect(illustration.innerHTML).not.toMatch(/#[0-9a-f]{6}/i);
  });

  it("hides the illustration from screen readers, since it is decorative", () => {
    expect(
      byTestId("premium-trial-welcome-illustration").nativeElement.getAttribute("aria-hidden"),
    ).toBe("true");
  });
});
