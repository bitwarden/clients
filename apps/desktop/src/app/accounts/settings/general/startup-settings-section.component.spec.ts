import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

import { DeviceType } from "@bitwarden/common/enums";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { MessagingService } from "@bitwarden/common/platform/abstractions/messaging.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";

import { DesktopSettingsService } from "../../../../platform/services/desktop-settings.service";
import { settingsRowId } from "../definitions/setting-definition";

import { GENERAL_SETTINGS_SECTIONS } from "./general-settings.sections";
import { StartupSettingsSectionComponent } from "./startup-settings-section.component";

describe("StartupSettingsSectionComponent", () => {
  let component: StartupSettingsSectionComponent;
  let fixture: ComponentFixture<StartupSettingsSectionComponent>;
  let originalIpc: unknown;

  let desktopSettingsService: MockProxy<DesktopSettingsService>;
  let messagingService: MockProxy<MessagingService>;
  let platformUtilsService: MockProxy<PlatformUtilsService>;

  beforeEach(async () => {
    originalIpc = (global as any).ipc;
    (global as any).ipc = { platform: { isDev: false, isWindowsStore: false } };

    desktopSettingsService = mock<DesktopSettingsService>();
    messagingService = mock<MessagingService>();
    platformUtilsService = mock<PlatformUtilsService>();
    const i18nService = mock<I18nService>();

    i18nService.t.mockImplementation((key: string) => key);
    desktopSettingsService.runInBackground$ = of(false);
    desktopSettingsService.openAtLogin$ = of(false);
    platformUtilsService.getDevice.mockReturnValue(DeviceType.WindowsDesktop);

    await TestBed.configureTestingModule({
      imports: [StartupSettingsSectionComponent],
      providers: [
        { provide: DesktopSettingsService, useValue: desktopSettingsService },
        { provide: I18nService, useValue: i18nService },
        { provide: MessagingService, useValue: messagingService },
        { provide: PlatformUtilsService, useValue: platformUtilsService },
      ],
    }).compileComponents();
  });

  afterEach(() => {
    (global as any).ipc = originalIpc;
  });

  /** Creates the component after the platform is mocked, and waits for it to read the settings. */
  async function render(): Promise<HTMLElement> {
    fixture = TestBed.createComponent(StartupSettingsSectionComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement;
  }

  it("renders a row for every setting its section declares", async () => {
    const page = await render();
    const section = GENERAL_SETTINGS_SECTIONS.find(
      (s) => s.component === StartupSettingsSectionComponent,
    )!;

    expect(section.settings.length).toBeGreaterThan(0);
    for (const setting of section.settings) {
      expect(page.querySelector(`#${settingsRowId(setting.id)}`)).not.toBeNull();
    }
  });

  it.each(["isDev", "isWindowsStore"])("hides open at login when %s", async (flag) => {
    (global as any).ipc.platform[flag] = true;

    const page = await render();

    expect(page.querySelector("#settings-row-openAtLogin")).toBeNull();
    expect(page.querySelector("#settings-row-runInBackground")).not.toBeNull();
  });

  it.each([
    [DeviceType.MacOsDesktop, "runInBackgroundDescMacVfo1"],
    [DeviceType.WindowsDesktop, "runInBackgroundDescVfo1"],
  ])("describes run in background for device type %s", async (device, descriptionKey) => {
    platformUtilsService.getDevice.mockReturnValue(device);

    const page = await render();

    expect(page.querySelector("#settings-row-runInBackground bit-hint")?.textContent).toContain(
      descriptionKey,
    );
  });

  it("saves run in background", async () => {
    await render();

    component["form"].controls.runInBackground.setValue(true);
    await component["saveRunInBackground"]();

    expect(desktopSettingsService.setRunInBackground).toHaveBeenCalledWith(true);
  });

  it.each([
    [true, "addOpenAtLogin"],
    [false, "removeOpenAtLogin"],
  ])("tells the main process when open at login is %s", async (open, message) => {
    await render();

    component["form"].controls.openAtLogin.setValue(open);
    await component["saveOpenAtLogin"]();

    expect(desktopSettingsService.setOpenAtLogin).toHaveBeenCalledWith(open);
    expect(messagingService.send).toHaveBeenCalledWith(message);
  });
});
