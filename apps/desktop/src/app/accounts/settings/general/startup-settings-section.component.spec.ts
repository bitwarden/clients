import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

import { DeviceType } from "@bitwarden/common/enums";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { MessagingService } from "@bitwarden/common/platform/abstractions/messaging.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";

import { DesktopSettingsService } from "../../../../platform/services/desktop-settings.service";
import { settingsRowId } from "../definitions/setting-definition";
import {
  SETTINGS_SEARCH_ENTRIES,
  SettingsStateService,
} from "../definitions/settings-state.service";
import { collectSettingsSearch } from "../search/settings-search.registry";

import { GENERAL_SETTINGS_SECTIONS } from "./general-settings.sections";
import {
  STARTUP_SETTINGS,
  StartupSettingsSectionComponent,
} from "./startup-settings-section.component";

describe("StartupSettingsSectionComponent", () => {
  const section = GENERAL_SETTINGS_SECTIONS.find(
    (s) => s.component === StartupSettingsSectionComponent,
  )!;

  let component: StartupSettingsSectionComponent;
  let fixture: ComponentFixture<StartupSettingsSectionComponent>;
  let originalIpc: unknown;

  let desktopSettingsService: MockProxy<DesktopSettingsService>;
  let messagingService: MockProxy<MessagingService>;

  beforeEach(async () => {
    originalIpc = (global as any).ipc;
    (global as any).ipc = { platform: { isDev: false, isWindowsStore: false } };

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
        {
          provide: SETTINGS_SEARCH_ENTRIES,
          useValue: collectSettingsSearch([{ id: "general", sections: [section] }]),
        },
        { provide: DesktopSettingsService, useValue: desktopSettingsService },
        { provide: I18nService, useValue: i18nService },
        { provide: MessagingService, useValue: messagingService },
        { provide: PlatformUtilsService, useValue: mock<PlatformUtilsService>() },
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

    expect(section.settings.length).toBeGreaterThan(0);
    for (const setting of section.settings) {
      expect(page.querySelector(`#${settingsRowId(setting.id)}`)).not.toBeNull();
    }
  });

  it.each(["isDev", "isWindowsStore"])("hides the open at login row when %s", async (flag) => {
    (global as any).ipc.platform[flag] = true;

    const page = await render();

    expect(page.querySelector(`#${settingsRowId("openAtLogin")}`)!.classList).toContain(
      "tw-hidden",
    );
    expect(page.querySelector(`#${settingsRowId("runInBackground")}`)!.classList).not.toContain(
      "tw-hidden",
    );
  });

  it("does not save the stored values it loads", async () => {
    desktopSettingsService.runInBackground$ = of(true);
    desktopSettingsService.openAtLogin$ = of(true);

    await render();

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

describe("STARTUP_SETTINGS", () => {
  let originalIpc: unknown;
  let platformUtilsService: MockProxy<PlatformUtilsService>;

  beforeEach(() => {
    originalIpc = (global as any).ipc;
    (global as any).ipc = { platform: { isDev: false, isWindowsStore: false } };

    platformUtilsService = mock<PlatformUtilsService>();
    platformUtilsService.getDevice.mockReturnValue(DeviceType.WindowsDesktop);

    TestBed.configureTestingModule({
      providers: [{ provide: PlatformUtilsService, useValue: platformUtilsService }],
    });
  });

  afterEach(() => {
    (global as any).ipc = originalIpc;
  });

  it.each([
    [DeviceType.MacOsDesktop, "runInBackgroundDescMac"],
    [DeviceType.WindowsDesktop, "runInBackgroundDesc"],
    [DeviceType.LinuxDesktop, "runInBackgroundDesc"],
  ])("describes run in background for device type %s", (device, descriptionKey) => {
    platformUtilsService.getDevice.mockReturnValue(device);

    expect(
      TestBed.runInInjectionContext(() =>
        STARTUP_SETTINGS.runInBackground.setup(),
      ).descriptionKey(),
    ).toBe(descriptionKey);
  });

  it("shows open at login in a regular build", () => {
    expect(STARTUP_SETTINGS.openAtLogin.setup().visible()).toBe(true);
  });

  it.each(["isDev", "isWindowsStore"])("hides open at login when %s", (flag) => {
    (global as any).ipc.platform[flag] = true;

    expect(STARTUP_SETTINGS.openAtLogin.setup().visible()).toBe(false);
  });
});
