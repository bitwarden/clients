import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { DesktopSettingsService } from "../../../../platform/services/desktop-settings.service";
import { settingsRowId } from "../definitions/setting-definition";
import {
  SETTINGS_SEARCH_SECTIONS,
  SettingsStateService,
} from "../definitions/settings-state.service";

import { ADVANCED_SETTINGS_SECTIONS } from "./advanced-settings.sections";
import { PerformanceSettingsSectionComponent } from "./performance-settings-section.component";

describe("PerformanceSettingsSectionComponent", () => {
  let component: PerformanceSettingsSectionComponent;
  let fixture: ComponentFixture<PerformanceSettingsSectionComponent>;

  let desktopSettingsService: MockProxy<DesktopSettingsService>;

  beforeEach(async () => {
    desktopSettingsService = mock<DesktopSettingsService>();
    const i18nService = mock<I18nService>();

    i18nService.t.mockImplementation((key: string) => key);
    desktopSettingsService.hardwareAcceleration$ = of(true);
    desktopSettingsService.setHardwareAcceleration.mockResolvedValue(undefined);

    await TestBed.configureTestingModule({
      imports: [PerformanceSettingsSectionComponent],
      providers: [
        SettingsStateService,
        { provide: SETTINGS_SEARCH_SECTIONS, useValue: [] },
        { provide: DesktopSettingsService, useValue: desktopSettingsService },
        { provide: I18nService, useValue: i18nService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(PerformanceSettingsSectionComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  });

  it("renders a row for every setting its section declares", () => {
    const section = ADVANCED_SETTINGS_SECTIONS.find(
      (s) => s.component === PerformanceSettingsSectionComponent,
    )!;

    expect(section.settings.length).toBeGreaterThan(0);
    for (const setting of section.settings) {
      expect(fixture.nativeElement.querySelector(`#${settingsRowId(setting.id)}`)).not.toBeNull();
    }
  });

  it("saves hardware acceleration when the switch changes", async () => {
    component["form"].controls.hardwareAcceleration.setValue(false);
    await fixture.whenStable();

    expect(desktopSettingsService.setHardwareAcceleration).toHaveBeenCalledWith(false);
  });
});
