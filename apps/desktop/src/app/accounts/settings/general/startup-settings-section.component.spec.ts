import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

import { DeviceType } from "@bitwarden/common/enums";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { MessagingService } from "@bitwarden/common/platform/abstractions/messaging.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";

import { DesktopSettingsService } from "../../../../platform/services/desktop-settings.service";
import { settingElementId } from "../definitions/setting-definition";
import { SETTINGS_STATE_PAGES, SettingsStateService } from "../definitions/settings-state.service";

import { GENERAL_SETTINGS_SECTIONS } from "./general-settings.sections";
import { StartupSettingsSectionComponent } from "./startup-settings-section.component";

let originalIpc: unknown;

beforeEach(() => {
  originalIpc = (global as any).ipc;
  (global as any).ipc = { platform: { isDev: false, isWindowsStore: false } };
});

afterEach(() => {
  (global as any).ipc = originalIpc;
});

const section = GENERAL_SETTINGS_SECTIONS.find(
  (s) => s.component === StartupSettingsSectionComponent,
)!;

describe("StartupSettingsSectionComponent", () => {
  let component: StartupSettingsSectionComponent;
  let fixture: ComponentFixture<StartupSettingsSectionComponent>;

  let desktopSettingsService: MockProxy<DesktopSettingsService>;
  let messagingService: MockProxy<MessagingService>;

  beforeEach(async () => {
    desktopSettingsService = mock<DesktopSettingsService>();
    messagingService = mock<MessagingService>();
    const i18nService = mock<I18nService>();

    i18nService.t.mockImplementation((key: string) => key);
    desktopSettingsService.runInBackground$ = of(false);
    desktopSettingsService.openAtLogin$ = of(false);

    await TestBed.configureTestingModule({
      imports: [StartupSettingsSectionComponent],
      providers: [
        SettingsStateService,
        { provide: SETTINGS_STATE_PAGES, useValue: [{ id: "general", sections: [section] }] },
        { provide: DesktopSettingsService, useValue: desktopSettingsService },
        { provide: I18nService, useValue: i18nService },
        { provide: MessagingService, useValue: messagingService },
        { provide: PlatformUtilsService, useValue: mock<PlatformUtilsService>() },
      ],
    }).compileComponents();
  });

  /** Creates the component after the stored settings are mocked, and waits for it to read them. */
  async function render() {
    fixture = TestBed.createComponent(StartupSettingsSectionComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it("renders every setting its section declares", async () => {
    await render();

    expect(Object.keys(section.settings).length).toBeGreaterThan(0);
    for (const setting of Object.values(section.settings)) {
      expect(
        fixture.nativeElement.querySelector(`#${settingElementId(setting.id)}`),
      ).not.toBeNull();
    }
  });

  it("loads the stored values without saving them", async () => {
    desktopSettingsService.runInBackground$ = of(true);
    desktopSettingsService.openAtLogin$ = of(true);

    await render();

    expect(component["form"].value).toEqual({ runInBackground: true, openAtLogin: true });
    expect(desktopSettingsService.setRunInBackground).not.toHaveBeenCalled();
    expect(desktopSettingsService.setOpenAtLogin).not.toHaveBeenCalled();
  });

  it("saves run in background when the switch changes", async () => {
    await render();

    component["form"].controls.runInBackground.setValue(true);
    await fixture.whenStable();

    expect(desktopSettingsService.setRunInBackground).toHaveBeenCalledWith(true);
  });

  it.each([
    [true, "addOpenAtLogin"],
    [false, "removeOpenAtLogin"],
  ])("tells the main process when open at login changes to %s", async (open, message) => {
    desktopSettingsService.openAtLogin$ = of(!open);
    await render();

    component["form"].controls.openAtLogin.setValue(open);
    await fixture.whenStable();

    expect(desktopSettingsService.setOpenAtLogin).toHaveBeenCalledWith(open);
    expect(messagingService.send).toHaveBeenCalledWith(message);
  });
});

describe("the startup section's overrides", () => {
  let platformUtilsService: MockProxy<PlatformUtilsService>;

  beforeEach(() => {
    platformUtilsService = mock<PlatformUtilsService>();

    TestBed.configureTestingModule({
      providers: [{ provide: PlatformUtilsService, useValue: platformUtilsService }],
    });
  });

  const overrides = () => TestBed.runInInjectionContext(section.setup!);

  it.each([
    [DeviceType.MacOsDesktop, "runInBackgroundDescMac"],
    [DeviceType.WindowsDesktop, "runInBackgroundDesc"],
    [DeviceType.LinuxDesktop, "runInBackgroundDesc"],
  ])("describes run in background for device type %s", (device, descriptionKey) => {
    platformUtilsService.getDevice.mockReturnValue(device);

    expect(overrides().runInBackground?.descriptionKey?.()).toBe(descriptionKey);
  });

  it("shows open at login in a regular build", () => {
    expect(overrides().openAtLogin?.visible?.()).toBe(true);
  });

  it.each(["isDev", "isWindowsStore"])("hides open at login when %s", (flag) => {
    (global as any).ipc.platform[flag] = true;

    expect(overrides().openAtLogin?.visible?.()).toBe(false);
  });
});
