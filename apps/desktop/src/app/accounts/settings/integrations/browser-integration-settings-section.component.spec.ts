import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { StateService } from "@bitwarden/common/platform/abstractions/state.service";

import { DesktopAutofillSettingsService } from "../../../../autofill/services/desktop-autofill-settings.service";
import { NativeMessagingManifestService } from "../../../services/native-messaging-manifest.service";
import { settingsRowId } from "../definitions/setting-definition";

import { BrowserIntegrationSettingsSectionComponent } from "./browser-integration-settings-section.component";
import { INTEGRATIONS_SETTINGS_SECTIONS } from "./integrations-settings.sections";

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

    await TestBed.configureTestingModule({
      imports: [BrowserIntegrationSettingsSectionComponent],
      providers: [
        { provide: DesktopAutofillSettingsService, useValue: desktopAutofillSettingsService },
        { provide: I18nService, useValue: i18nService },
        { provide: LogService, useValue: logService },
        { provide: NativeMessagingManifestService, useValue: nativeMessagingManifestService },
        { provide: StateService, useValue: stateService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(BrowserIntegrationSettingsSectionComponent);
    component = fixture.componentInstance;
  });

  afterEach(() => fixture.destroy());

  /** Renders the component after `ngOnInit` has loaded the stored setting. */
  async function render() {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const row = (): HTMLElement | null =>
    fixture.nativeElement.querySelector(`#${settingsRowId("duckDuckGoBrowserIntegration")}`);

  describe("DuckDuckGo integration", () => {
    it("toggles the DuckDuckGo form control from the switch", async () => {
      await render();
      const saveSpy = jest
        .spyOn(component as any, "saveDdgBrowserIntegration")
        .mockResolvedValue(undefined);

      const input: HTMLInputElement = row()!.querySelector(
        "app-settings-switch-row[formControlName='enableDuckDuckGoBrowserIntegration'] input[role='switch']",
      )!;
      const before = component["form"].value.enableDuckDuckGoBrowserIntegration;
      input.click();
      fixture.detectChanges();

      expect(component["form"].value.enableDuckDuckGoBrowserIntegration).toBe(!before);
      expect(saveSpy).toHaveBeenCalledTimes(1);
    });

    it("shows the stored setting", async () => {
      desktopAutofillSettingsService.enableDuckDuckGoBrowserIntegration$ = of(true);

      await render();

      expect(component["form"].value.enableDuckDuckGoBrowserIntegration).toBe(true);
    });

    it("saves the setting, its legacy copy and the native messaging manifest", async () => {
      await render();
      component["form"].controls.enableDuckDuckGoBrowserIntegration.setValue(true);

      await component["saveDdgBrowserIntegration"]();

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

      await component["saveDdgBrowserIntegration"]();

      expect(logService.error).toHaveBeenCalledWith(
        "Error in DDG browser integration: Error: failed",
      );
    });
  });

  it("renders a row for every setting its section declares", async () => {
    const section = INTEGRATIONS_SETTINGS_SECTIONS.find(
      (s) => s.component === BrowserIntegrationSettingsSectionComponent,
    )!;

    await render();

    expect(section.settings.length).toBeGreaterThan(0);
    for (const setting of section.settings) {
      expect(fixture.nativeElement.querySelector(`#${settingsRowId(setting.id)}`)).not.toBeNull();
    }
  });
});
