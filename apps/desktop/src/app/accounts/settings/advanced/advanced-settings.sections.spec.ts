import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";

import { DeviceType } from "@bitwarden/common/enums";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";

import { SettingOverrides } from "../definitions/setting-definition";

import { ADVANCED_SETTINGS_SECTIONS } from "./advanced-settings.sections";

describe("Advanced settings sections", () => {
  let platformUtilsService: MockProxy<PlatformUtilsService>;

  const privacy = ADVANCED_SETTINGS_SECTIONS.find((s) => s.id === "privacy")!;
  const setUpPrivacy = (): Readonly<Record<string, SettingOverrides>> =>
    TestBed.runInInjectionContext(() => privacy.setup!());

  beforeEach(() => {
    platformUtilsService = mock<PlatformUtilsService>();

    TestBed.configureTestingModule({
      providers: [{ provide: PlatformUtilsService, useValue: platformUtilsService }],
    });
  });

  it("hides the allow screenshots setting on Linux", async () => {
    platformUtilsService.getDevice.mockReturnValue(DeviceType.LinuxDesktop);

    expect(setUpPrivacy()["allowScreenshots"].visible!()).toBe(false);
  });

  it.each([DeviceType.MacOsDesktop, DeviceType.WindowsDesktop])(
    "shows the allow screenshots setting on device type %s",
    async (deviceType) => {
      platformUtilsService.getDevice.mockReturnValue(deviceType);

      expect(setUpPrivacy()["allowScreenshots"].visible!()).toBe(true);
    },
  );
});
