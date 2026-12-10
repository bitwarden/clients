import { DebugElement } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

import { DomainSettingsService } from "@bitwarden/common/autofill/services/domain-settings.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { MessagingService } from "@bitwarden/common/platform/abstractions/messaging.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { ThemeType } from "@bitwarden/common/platform/enums";
import { ThemeStateService } from "@bitwarden/common/platform/theming/theme-state.service";
import { VaultCopyButtonsService } from "@bitwarden/vault";

import { DesktopSettingsService } from "../../../../platform/services/desktop-settings.service";

import { GeneralSettingsComponent } from "./general-settings.component";

/** Walks up from a switch to its owning `bit-form-control` (the switch and state text are wrapped in a span). */
function closestFormControl(el: DebugElement): DebugElement | null {
  let current: DebugElement | null = el.parent;
  while (current && current.name !== "bit-form-control") {
    current = current.parent;
  }
  return current;
}

describe("GeneralSettingsComponent", () => {
  let component: GeneralSettingsComponent;
  let fixture: ComponentFixture<GeneralSettingsComponent>;
  let originalIpc: any;

  let i18nService: MockProxy<I18nService>;
  let desktopSettingsService: MockProxy<DesktopSettingsService>;
  let domainSettingsService: MockProxy<DomainSettingsService>;
  let themeStateService: MockProxy<ThemeStateService>;
  let vaultCopyButtonsService: MockProxy<VaultCopyButtonsService>;

  beforeEach(async () => {
    originalIpc = (global as any).ipc;
    (global as any).ipc = {
      platform: {
        isDev: false,
        isWindowsStore: false,
      },
    };

    i18nService = mock<I18nService>();
    desktopSettingsService = mock<DesktopSettingsService>();
    domainSettingsService = mock<DomainSettingsService>();
    themeStateService = mock<ThemeStateService>();
    vaultCopyButtonsService = mock<VaultCopyButtonsService>();

    i18nService.supportedTranslationLocales = [];
    i18nService.t.mockImplementation((key: string) => key);
    i18nService.userSetLocale$ = of("en");
    desktopSettingsService.runInBackground$ = of(false);
    desktopSettingsService.openAtLogin$ = of(false);
    domainSettingsService.showFavicons$ = of(false);
    themeStateService.selectedTheme$ = of(ThemeType.System);
    vaultCopyButtonsService.showQuickCopyActions$ = of(false);

    await TestBed.configureTestingModule({
      imports: [GeneralSettingsComponent],
      providers: [
        { provide: DesktopSettingsService, useValue: desktopSettingsService },
        { provide: DomainSettingsService, useValue: domainSettingsService },
        { provide: I18nService, useValue: i18nService },
        { provide: MessagingService, useValue: mock<MessagingService>() },
        { provide: PlatformUtilsService, useValue: mock<PlatformUtilsService>() },
        { provide: ThemeStateService, useValue: themeStateService },
        { provide: VaultCopyButtonsService, useValue: vaultCopyButtonsService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(GeneralSettingsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    (global as any).ipc = originalIpc;
  });

  it("runs the favicon save handler once, after the form value has changed", async () => {
    await component.ngOnInit();
    fixture.detectChanges();

    const seen: unknown[] = [];
    const saveSpy = jest.spyOn(component as any, "saveFavicons").mockImplementation(async () => {
      seen.push((component as any).form.value.enableFavicons);
    });

    const input: HTMLInputElement = fixture.debugElement
      .query(By.css("bit-switch[formControlName='enableFavicons']"))
      .nativeElement.querySelector("input[role='switch']");
    const before = input.checked;
    input.click();
    fixture.detectChanges();

    expect(saveSpy).toHaveBeenCalledTimes(1);
    expect(seen).toEqual([!before]);
  });

  describe("switch state text", () => {
    const stateTexts = () =>
      fixture.debugElement
        .queryAll(By.css("bit-switch[formControlName='showQuickCopyActions']"))
        .map((el) =>
          closestFormControl(el)
            ?.query(By.css("[data-testid='settings-switch-state']"))
            ?.nativeElement.textContent?.trim(),
        );

    test.each([
      [true, "turnedOn"],
      [false, "turnedOff"],
    ])("shows the visible state text for a control set to %s", async (stored, text) => {
      vaultCopyButtonsService.showQuickCopyActions$ = of(stored);

      await component.ngOnInit();
      fixture.detectChanges();

      expect(stateTexts()).toEqual([text]);
    });

    it("updates the state text when the control value changes", async () => {
      vaultCopyButtonsService.showQuickCopyActions$ = of(false);
      await component.ngOnInit();
      fixture.detectChanges();
      expect(stateTexts()).toEqual(["turnedOff"]);

      component["form"].controls.showQuickCopyActions.setValue(true);
      fixture.detectChanges();

      expect(stateTexts()).toEqual(["turnedOn"]);
    });
  });

  describe("quick copy actions", () => {
    it("renders the quick copy actions checkbox", async () => {
      await component.ngOnInit();
      fixture.detectChanges();

      const showQuickCopyActionsInput = fixture.debugElement.query(
        By.css("bit-switch[formControlName='showQuickCopyActions']"),
      );
      expect(showQuickCopyActionsInput).not.toBeNull();
      expect(
        showQuickCopyActionsInput.nativeElement.querySelector(
          "input[type='checkbox'][role='switch']",
        ),
      ).not.toBeNull();
    });

    test.each([true, false])(
      "initializes the form control from the stored setting when it is %s",
      async (stored) => {
        vaultCopyButtonsService.showQuickCopyActions$ = of(stored);

        await component.ngOnInit();

        expect(component["form"].controls.showQuickCopyActions.value).toBe(stored);
      },
    );

    test.each([true, false])("saves the new value when set to %s", async (value) => {
      await component.ngOnInit();

      component["form"].controls.showQuickCopyActions.setValue(value);
      await component["saveQuickCopyActions"]();

      expect(vaultCopyButtonsService.setShowQuickCopyActions).toHaveBeenLastCalledWith(value);
    });
  });

  describe("theme valueChanges", () => {
    it("saves the new theme value when changed", async () => {
      await component.ngOnInit();

      component["form"].controls.theme.setValue(ThemeType.Dark);

      expect(themeStateService.setSelectedTheme).toHaveBeenLastCalledWith(ThemeType.Dark);
    });
  });

  describe("locale valueChanges", () => {
    it("saves the new locale value when changed", async () => {
      await component.ngOnInit();

      component["form"].controls.locale.setValue("fr");

      expect(i18nService.setLocale).toHaveBeenLastCalledWith("fr");
    });
  });
});
