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
import { Subject } from "rxjs";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { DIALOG_DATA, DialogRef } from "@bitwarden/components";

import {
  PremiumTrialWelcomeDialogComponent,
  PremiumTrialWelcomeResult,
} from "./premium-trial-welcome-dialog.component";

describe("PremiumTrialWelcomeDialogComponent", () => {
  let fixture: ComponentFixture<PremiumTrialWelcomeDialogComponent>;
  let dialogRef: MockProxy<DialogRef<PremiumTrialWelcomeResult>>;
  let closed$: Subject<void>;
  let play: jest.SpyInstance;
  let pause: jest.SpyInstance;

  const byTestId = (id: string) => fixture.debugElement.query(By.css(`[data-testid="${id}"]`));

  beforeEach(async () => {
    dialogRef = mock<DialogRef<PremiumTrialWelcomeResult>>();
    closed$ = new Subject<void>();
    Object.assign(dialogRef, { closed: closed$ });
    // JSDOM does not implement media playback.
    play = jest.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
    pause = jest.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation();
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

    render();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    delete (window as { matchMedia?: unknown }).matchMedia;
  });

  const render = () => {
    fixture = TestBed.createComponent(PremiumTrialWelcomeDialogComponent);
    fixture.detectChanges();
    TestBed.tick();
  };

  const animation = () =>
    byTestId("premium-trial-welcome-animation").nativeElement as HTMLVideoElement;
  const withDuration = (video: HTMLVideoElement, seconds: number) =>
    Object.defineProperty(video, "duration", { value: seconds, configurable: true });

  it("says premium is unlocked for the length of the trial", () => {
    // The i18n pipe always passes three arguments; the unused ones are empty.
    expect(byTestId("premium-trial-welcome-body").nativeElement.textContent.trim()).toMatch(
      /^premiumTrialWelcomeBody:14(:|$)/,
    );
  });

  it("stacks its two choices at full width, import first", () => {
    const footer = fixture.debugElement.query(By.css("[bitDialogFooter]")).nativeElement;
    const buttons = [...footer.querySelectorAll("button")] as HTMLButtonElement[];

    expect(footer.classList).toContain("tw-flex-col");
    expect(buttons.map((button) => button.getAttribute("data-testid"))).toEqual([
      "premium-trial-welcome-import",
      "premium-trial-welcome-add-item",
    ]);
    buttons.forEach((button) => expect(button.classList).toContain("tw-w-full"));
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

  describe("the vault animation", () => {
    it("plays once, without looping, when the sheet opens", () => {
      expect(play).toHaveBeenCalledTimes(1);
      expect(animation().loop).toBe(false);
    });

    it("shows the still illustration inside the video, as its fallback", () => {
      expect(animation().querySelector("bit-svg")).not.toBeNull();
    });

    it("shows the still illustration in its place when the video cannot be loaded", () => {
      animation().dispatchEvent(new Event("error"));
      fixture.detectChanges();

      expect(byTestId("premium-trial-welcome-animation")).toBeNull();
      expect(byTestId("premium-trial-welcome-still")).not.toBeNull();
    });

    it.each([
      ["import", "premium-trial-welcome-import"],
      ["add item", "premium-trial-welcome-add-item"],
    ])("jumps to its end state when the %s choice is made", (_, testId) => {
      withDuration(animation(), 8);

      byTestId(testId).nativeElement.click();

      expect(pause).toHaveBeenCalled();
      expect(animation().currentTime).toBe(8);
    });

    it("jumps to its end state when the sheet is closed", () => {
      withDuration(animation(), 8);

      closed$.next();

      expect(pause).toHaveBeenCalled();
      expect(animation().currentTime).toBe(8);
    });

    it("is not played for a user who prefers reduced motion, and shows its end state", () => {
      TestBed.resetTestingModule();
      jest.restoreAllMocks();
      play = jest.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
      pause = jest.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation();
      window.matchMedia = jest.fn().mockReturnValue({ matches: true });
      Object.defineProperty(HTMLMediaElement.prototype, "duration", {
        value: 8,
        configurable: true,
      });
      TestBed.configureTestingModule({
        imports: [PremiumTrialWelcomeDialogComponent],
        providers: [
          { provide: DialogRef, useValue: Object.assign(mock<DialogRef>(), { closed: closed$ }) },
          { provide: DIALOG_DATA, useValue: { lengthDays: 14 } },
          { provide: I18nService, useValue: mock<I18nService>() },
        ],
      });
      render();

      expect(play).not.toHaveBeenCalled();
      expect(animation().currentTime).toBe(8);
      delete (HTMLMediaElement.prototype as { duration?: unknown }).duration;
    });
  });
});
