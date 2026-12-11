import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";

import { DeviceType } from "@bitwarden/common/enums";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";

import { SettingBinding } from "../definitions/setting-definition";

import { GENERAL_SETTINGS_SECTIONS } from "./general-settings.sections";

describe("General settings sections", () => {
  let originalIpc: unknown;
  let platformUtilsService: MockProxy<PlatformUtilsService>;

  const startup = GENERAL_SETTINGS_SECTIONS.find((s) => s.id === "startup")!;
  const setUpStartup = (): Readonly<Record<string, SettingBinding>> =>
    TestBed.runInInjectionContext(() => startup.setup!());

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
    [DeviceType.MacOsDesktop, "runInBackgroundDescMacVfo1"],
    [DeviceType.WindowsDesktop, "runInBackgroundDescVfo1"],
    [DeviceType.LinuxDesktop, "runInBackgroundDescVfo1"],
  ])("describes run in background for device type %s", async (device, descriptionKey) => {
    platformUtilsService.getDevice.mockReturnValue(device);

    const copy = setUpStartup()["runInBackground"].copy!();

    expect(copy.descriptionKey).toBe(descriptionKey);
  });

  it("shows open at login in a regular build", async () => {
    expect(setUpStartup()["openAtLogin"].visible!()).toBe(true);
  });

  it.each(["isDev", "isWindowsStore"])("hides open at login when %s", async (flag) => {
    (global as any).ipc.platform[flag] = true;

    expect(setUpStartup()["openAtLogin"].visible!()).toBe(false);
  });
});
