import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { DesktopSettingsService } from "../../../../platform/services/desktop-settings.service";
import { settingElementId } from "../definitions/setting-definition";
import { SETTINGS_STATE_PAGES, SettingsStateService } from "../definitions/settings-state.service";

import { ADVANCED_SETTINGS_SECTIONS } from "./advanced-settings.sections";
import { PerformanceSettingsSectionComponent } from "./performance-settings-section.component";

const section = ADVANCED_SETTINGS_SECTIONS.find(
  (s) => s.component === PerformanceSettingsSectionComponent,
)!;

describe("PerformanceSettingsSectionComponent", () => {
  let component: PerformanceSettingsSectionComponent;
  let fixture: ComponentFixture<PerformanceSettingsSectionComponent>;

  let desktopSettingsService: MockProxy<DesktopSettingsService>;

  beforeEach(async () => {
    desktopSettingsService = mock<DesktopSettingsService>();
    const i18nService = mock<I18nService>();

    i18nService.t.mockImplementation((key: string) => key);
    desktopSettingsService.hardwareAcceleration$ = of(true);
    desktopSettingsService.setHardwareAcceleration.mockResolvedValue();

    await TestBed.configureTestingModule({
      imports: [PerformanceSettingsSectionComponent],
      providers: [
        SettingsStateService,
        { provide: SETTINGS_STATE_PAGES, useValue: [{ id: "advanced", sections: [section] }] },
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

  it("renders every setting its section declares", () => {
    expect(Object.keys(section.settings).length).toBeGreaterThan(0);
    for (const setting of Object.values(section.settings)) {
      expect(
        fixture.nativeElement.querySelector(`#${settingElementId(setting.id)}`),
      ).not.toBeNull();
    }
  });

  it("saves hardware acceleration when changed", async () => {
    component["form"].controls.hardwareAcceleration.setValue(false);
    await fixture.whenStable();

    expect(desktopSettingsService.setHardwareAcceleration).toHaveBeenCalledWith(false);
  });
});
