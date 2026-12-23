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

import { ApplicationRef } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { provideRouter } from "@angular/router";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, Observable, of, Subject } from "rxjs";

import { AbstractThemingService } from "@bitwarden/angular/platform/services/theming/theming.service.abstraction";
import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { Theme, ThemeTypes } from "@bitwarden/common/platform/enums";
import { DIALOG_DATA, DialogRef, DialogService } from "@bitwarden/components";

import {
  PremiumTrialWelcomeDialogComponent,
  PremiumTrialWelcomeResult,
} from "./premium-trial-welcome-dialog.component";

describe("PremiumTrialWelcomeDialogComponent", () => {
  let fixture: ComponentFixture<PremiumTrialWelcomeDialogComponent>;
  let dialogRef: MockProxy<DialogRef<PremiumTrialWelcomeResult>>;
  let play: jest.SpyInstance;
  let pause: jest.SpyInstance;
  let theme$: BehaviorSubject<Theme>;
  let themingService: { theme$: Observable<Theme> };

  const mediaQueryList = (media: string, matches: boolean): MediaQueryList => ({
    matches,
    media,
    onchange: null,
    addListener: jest.fn(),
    removeListener: jest.fn(),
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
    dispatchEvent: jest.fn(),
  });
  const byTestId = (id: string) => fixture.debugElement.query(By.css(`[data-testid="${id}"]`));

  beforeEach(async () => {
    theme$ = new BehaviorSubject<Theme>(ThemeTypes.Light);
    themingService = { theme$ };
    // bit-dialog reads these two; a bare mock would answer both with a function.
    dialogRef = mock<DialogRef<PremiumTrialWelcomeResult>>({
      disableClose: false,
      isDrawer: false,
    });
    window.matchMedia = jest.fn((query: string) => mediaQueryList(query, false));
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
        { provide: AbstractThemingService, useValue: themingService },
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
    const actions = byTestId("premium-trial-welcome-actions").nativeElement;
    const buttons = [...actions.querySelectorAll("button")] as HTMLButtonElement[];

    expect(actions.classList).toContain("tw-flex-col");
    expect(buttons.map((button) => button.getAttribute("data-testid"))).toEqual([
      "premium-trial-welcome-import",
      "premium-trial-welcome-add-item",
    ]);
    buttons.forEach((button) => expect(button.classList).toContain("tw-w-full"));
  });

  it("puts the illustration in the dialog's image header, above the title", () => {
    const illustration = byTestId("premium-trial-welcome-illustration").nativeElement;
    const title = byTestId("premium-trial-welcome-title").nativeElement;

    expect(illustration.closest("header")).not.toBeNull();
    expect(
      illustration.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(title.textContent.trim()).toMatch(/^premiumTrialWelcomeTitle/);
  });

  it("sets its title in the 24 Medium heading style", () => {
    const title = byTestId("premium-trial-welcome-title").nativeElement as HTMLElement;

    expect(title.classList).toContain("!tw-text-2xl");
    expect(title.classList).toContain("tw-font-medium");
  });

  it("marks its title as the one that names the dialog", () => {
    // The id is the one bit-dialog's title directive gives the heading it names the dialog after.
    expect(byTestId("premium-trial-welcome-title").nativeElement.id).toMatch(/^bit-dialog-title-/);
  });

  it("closes with no choice from the close button", () => {
    byTestId("bit-dialog-dismiss").nativeElement.click();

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
    // Drawn with the theme's illustration colors, so it follows light and dark mode.
    expect(illustration.innerHTML).not.toMatch(/#[0-9a-f]{6}/i);
  });

  it("hides the illustration from screen readers, since it is decorative", () => {
    expect(
      byTestId("premium-trial-welcome-illustration").nativeElement.getAttribute("aria-hidden"),
    ).toBe("true");
  });

  it("renders when opened through the dialog service", async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        DialogService,
        provideRouter([]),
        {
          provide: AuthService,
          useValue: { getAuthStatus: () => of(AuthenticationStatus.Unlocked) },
        },
        { provide: LogService, useValue: mock<LogService>() },
        { provide: I18nService, useValue: mock<I18nService>() },
        { provide: AbstractThemingService, useValue: themingService },
      ],
    });

    const ref = PremiumTrialWelcomeDialogComponent.open(TestBed.inject(DialogService), {
      lengthDays: 30,
    });
    await TestBed.inject(ApplicationRef).whenStable();

    expect(document.querySelector('[data-testid="premium-trial-welcome-title"]')).not.toBeNull();
    await ref.close();
  });

  describe("the vault animation", () => {
    it("plays once, without looping, when the sheet opens", () => {
      expect(play).toHaveBeenCalledTimes(1);
      expect(animation().loop).toBe(false);
    });

    it("is muted, which browsers require of a video that plays without a click", () => {
      expect(animation().muted).toBe(true);
    });

    it.each([
      [ThemeTypes.Light, "vault-welcome-animation.mp4"],
      [ThemeTypes.Dark, "vault-welcome-animation.dark.mp4"],
    ])("plays the %s theme's video", (theme, file) => {
      theme$.next(theme);
      render();

      expect(animation().getAttribute("src")).toBe(`../../../images/premium-trial/${file}`);
    });

    it("waits for the theme before showing and playing the video", () => {
      const pendingTheme$ = new Subject<Theme>();
      themingService.theme$ = pendingTheme$;
      play.mockClear();
      render();
      expect(byTestId("premium-trial-welcome-animation")).toBeNull();
      expect(play).not.toHaveBeenCalled();

      pendingTheme$.next(ThemeTypes.Dark);
      fixture.detectChanges();

      expect(animation().getAttribute("src")).toContain("vault-welcome-animation.dark.mp4");
      expect(play).toHaveBeenCalledTimes(1);
    });

    it("keeps the same video when the theme changes while the sheet is open", () => {
      theme$.next(ThemeTypes.Dark);
      fixture.detectChanges();

      expect(animation().getAttribute("src")).toContain("vault-welcome-animation.mp4");
    });

    it("keeps the still illustration beneath the video, for where video is not supported", () => {
      const header = byTestId("premium-trial-welcome-illustration").nativeElement as HTMLElement;

      expect(byTestId("premium-trial-welcome-still")).not.toBeNull();
      expect(header.contains(animation())).toBe(true);
      expect(animation().classList).toContain("tw-absolute");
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

    it("is not played for a user who prefers reduced motion, and shows its end state", () => {
      TestBed.resetTestingModule();
      jest.restoreAllMocks();
      play = jest.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
      pause = jest.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation();
      window.matchMedia = jest.fn((query: string) =>
        mediaQueryList(query, query === "(prefers-reduced-motion: reduce)"),
      );
      TestBed.configureTestingModule({
        imports: [PremiumTrialWelcomeDialogComponent],
        providers: [
          { provide: DialogRef, useValue: mock<DialogRef>() },
          { provide: DIALOG_DATA, useValue: { lengthDays: 14 } },
          { provide: I18nService, useValue: mock<I18nService>() },
          { provide: AbstractThemingService, useValue: themingService },
        ],
      });
      render();
      withDuration(animation(), 8);
      animation().dispatchEvent(new Event("loadedmetadata"));

      expect(play).not.toHaveBeenCalled();
      expect(animation().currentTime).toBe(8);
    });

    it("shows its end state when the browser blocks it from playing", async () => {
      play.mockRejectedValue(new DOMException("blocked", "NotAllowedError"));
      render();
      withDuration(animation(), 8);

      await new Promise(process.nextTick);

      expect(animation().currentTime).toBe(8);
    });
  });
});
