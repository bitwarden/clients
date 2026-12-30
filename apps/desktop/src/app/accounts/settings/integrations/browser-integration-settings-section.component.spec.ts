import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

import { DeviceType } from "@bitwarden/common/enums";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { StateService } from "@bitwarden/common/platform/abstractions/state.service";

import { DesktopAutofillSettingsService } from "../../../../autofill/services/desktop-autofill-settings.service";
import { NativeMessagingManifestService } from "../../../services/native-messaging-manifest.service";
import { settingElementId } from "../definitions/setting-definition";
import { SETTINGS_STATE_PAGES, SettingsStateService } from "../definitions/settings-state.service";

import { BrowserIntegrationSettingsSectionComponent } from "./browser-integration-settings-section.component";
import { INTEGRATIONS_SETTINGS_SECTIONS } from "./integrations-settings.sections";

const section = INTEGRATIONS_SETTINGS_SECTIONS.find(
  (s) => s.component === BrowserIntegrationSettingsSectionComponent,
)!;

describe("BrowserIntegrationSettingsSectionComponent", () => {
  let component: BrowserIntegrationSettingsSectionComponent;
  let fixture: ComponentFixture<BrowserIntegrationSettingsSectionComponent>;

  let desktopAutofillSettingsService: MockProxy<DesktopAutofillSettingsService>;
  let logService: MockProxy<LogService>;
  let nativeMessagingManifestService: MockProxy<NativeMessagingManifestService>;
  let stateService: MockProxy<StateService>;

  beforeEach(async () => {
    desktopAutofillSettingsService = mock<DesktopAutofillSettingsService>();
    logService = mock<LogService>();
    nativeMessagingManifestService = mock<NativeMessagingManifestService>();
    stateService = mock<StateService>();
    const i18nService = mock<I18nService>();

    i18nService.t.mockImplementation((key: string) => key);
    desktopAutofillSettingsService.enableDuckDuckGoBrowserIntegration$ = of(false);
    nativeMessagingManifestService.generateDuckDuckGo.mockResolvedValue(null);
    desktopAutofillSettingsService.setEnableDuckDuckGoBrowserIntegration.mockResolvedValue();
    stateService.setEnableDuckDuckGoBrowserIntegration.mockResolvedValue();

    await TestBed.configureTestingModule({
      imports: [BrowserIntegrationSettingsSectionComponent],
      providers: [
        SettingsStateService,
        { provide: SETTINGS_STATE_PAGES, useValue: [{ id: "integrations", sections: [section] }] },
        { provide: DesktopAutofillSettingsService, useValue: desktopAutofillSettingsService },
        { provide: I18nService, useValue: i18nService },
        { provide: LogService, useValue: logService },
        { provide: NativeMessagingManifestService, useValue: nativeMessagingManifestService },
        {
          provide: PlatformUtilsService,
          useValue: { getDevice: () => DeviceType.MacOsDesktop },
        },
        { provide: StateService, useValue: stateService },
      ],
    }).compileComponents();
  });

  afterEach(() => fixture?.destroy());

  /** Creates the component after the stored setting is mocked, and waits for it to load. */
  async function render() {
    fixture = TestBed.createComponent(BrowserIntegrationSettingsSectionComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  describe("DuckDuckGo integration", () => {
    it("loads the stored setting", async () => {
      desktopAutofillSettingsService.enableDuckDuckGoBrowserIntegration$ = of(true);

      await render();

      expect(component["form"].value.duckDuckGoBrowserIntegration).toBe(true);
    });

    it("saves the setting, its legacy copy and the native messaging manifest", async () => {
      await render();

      component["form"].controls.duckDuckGoBrowserIntegration.setValue(true);
      await fixture.whenStable();

      expect(
        desktopAutofillSettingsService.setEnableDuckDuckGoBrowserIntegration,
      ).toHaveBeenCalledWith(true);
      expect(stateService.setEnableDuckDuckGoBrowserIntegration).toHaveBeenCalledWith(true);
      expect(nativeMessagingManifestService.generateDuckDuckGo).toHaveBeenCalledWith(true);
      expect(logService.error).not.toHaveBeenCalled();
    });

    it("logs an error when the native messaging manifest cannot be generated", async () => {
      nativeMessagingManifestService.generateDuckDuckGo.mockResolvedValue(new Error("failed"));
      await render();

      component["form"].controls.duckDuckGoBrowserIntegration.setValue(true);
      await fixture.whenStable();

      expect(logService.error).toHaveBeenCalledWith(
        "Error in DDG browser integration: Error: failed",
      );
    });
  });

  it("renders every setting its section declares", async () => {
    await render();

    expect(Object.keys(section.settings).length).toBeGreaterThan(0);
    for (const setting of Object.values(section.settings)) {
      expect(
        fixture.nativeElement.querySelector(`#${settingElementId(setting.id)}`),
      ).not.toBeNull();
    }
  });
});
