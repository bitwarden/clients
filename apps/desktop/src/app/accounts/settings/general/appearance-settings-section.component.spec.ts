import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { ThemeType } from "@bitwarden/common/platform/enums";
import { ThemeStateService } from "@bitwarden/common/platform/theming/theme-state.service";

import { settingsRowId } from "../definitions/setting-definition";
import {
  SETTINGS_SEARCH_ENTRIES,
  SettingsStateService,
} from "../definitions/settings-state.service";
import { collectSettingsSearch } from "../search/settings-search.registry";

import { AppearanceSettingsSectionComponent } from "./appearance-settings-section.component";
import { GENERAL_SETTINGS_SECTIONS } from "./general-settings.sections";

describe("AppearanceSettingsSectionComponent", () => {
  const section = GENERAL_SETTINGS_SECTIONS.find(
    (s) => s.component === AppearanceSettingsSectionComponent,
  )!;

  let component: AppearanceSettingsSectionComponent;
  let fixture: ComponentFixture<AppearanceSettingsSectionComponent>;

  let i18nService: MockProxy<I18nService>;
  let themeStateService: MockProxy<ThemeStateService>;

  beforeEach(async () => {
    i18nService = mock<I18nService>();
    themeStateService = mock<ThemeStateService>();

    i18nService.supportedTranslationLocales = ["fr", "en"];
    i18nService.localeNames = new Map([["fr", "Français"]]);
    i18nService.collator = new Intl.Collator("en");
    i18nService.t.mockImplementation((key: string) => key);
    i18nService.userSetLocale$ = of("en");
    i18nService.setLocale.mockResolvedValue(undefined);
    themeStateService.selectedTheme$ = of(ThemeType.System);
    themeStateService.setSelectedTheme.mockResolvedValue(undefined);

    await TestBed.configureTestingModule({
      imports: [AppearanceSettingsSectionComponent],
      providers: [
        SettingsStateService,
        {
          provide: SETTINGS_SEARCH_ENTRIES,
          useValue: collectSettingsSearch([{ id: "general", sections: [section] }]),
        },
        { provide: I18nService, useValue: i18nService },
        { provide: ThemeStateService, useValue: themeStateService },
      ],
    }).compileComponents();
  });

  /** Creates the component after the stored settings are mocked, and waits for it to read them. */
  async function render() {
    fixture = TestBed.createComponent(AppearanceSettingsSectionComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it("renders a row for every setting its section declares", async () => {
    await render();

    expect(section.settings.length).toBeGreaterThan(0);
    for (const setting of section.settings) {
      expect(fixture.nativeElement.querySelector(`#${settingsRowId(setting.id)}`)).not.toBeNull();
    }
  });

  it("lists the default locale first, then the sorted locales with their names", async () => {
    await render();

    expect(component["localeOptions"].map((o) => [o.label, o.value])).toEqual([
      ["default", null],
      ["en", "en"],
      ["fr - Français", "fr"],
    ]);
  });

  it("loads the stored values without saving them", async () => {
    themeStateService.selectedTheme$ = of(ThemeType.Dark);
    i18nService.userSetLocale$ = of("fr");

    await render();

    expect(component["form"].value).toEqual({ theme: ThemeType.Dark, language: "fr" });
    expect(themeStateService.setSelectedTheme).not.toHaveBeenCalled();
    expect(i18nService.setLocale).not.toHaveBeenCalled();
  });

  it("saves the theme when it changes", async () => {
    await render();

    component["form"].controls.theme.setValue(ThemeType.Dark);
    await fixture.whenStable();

    expect(themeStateService.setSelectedTheme).toHaveBeenCalledWith(ThemeType.Dark);
  });

  it("does not save a cleared theme", async () => {
    await render();

    component["form"].controls.theme.setValue(null);
    await fixture.whenStable();

    expect(themeStateService.setSelectedTheme).not.toHaveBeenCalled();
  });

  it("saves the locale when it changes", async () => {
    await render();

    component["form"].controls.language.setValue("fr");
    await fixture.whenStable();

    expect(i18nService.setLocale).toHaveBeenCalledWith("fr");
  });
});
