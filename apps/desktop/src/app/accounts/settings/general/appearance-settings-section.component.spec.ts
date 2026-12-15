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
    themeStateService.selectedTheme$ = of(ThemeType.System);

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

    fixture = TestBed.createComponent(AppearanceSettingsSectionComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  });

  it("renders a row for every setting its section declares", () => {
    expect(section.settings.length).toBeGreaterThan(0);
    for (const setting of section.settings) {
      expect(fixture.nativeElement.querySelector(`#${settingsRowId(setting.id)}`)).not.toBeNull();
    }
  });

  it("lists the default locale first, then the sorted locales with their names", () => {
    expect(component["localeOptions"].map((o) => [o.label, o.value])).toEqual([
      ["default", null],
      ["en", "en"],
      ["fr - Français", "fr"],
    ]);
  });

  describe("theme valueChanges", () => {
    it("saves the new theme value when changed", () => {
      component["form"].controls.theme.setValue(ThemeType.Dark);

      expect(themeStateService.setSelectedTheme).toHaveBeenLastCalledWith(ThemeType.Dark);
    });
  });

  describe("language valueChanges", () => {
    it("saves the new locale value when changed", () => {
      component["form"].controls.language.setValue("fr");

      expect(i18nService.setLocale).toHaveBeenLastCalledWith("fr");
    });
  });
});
